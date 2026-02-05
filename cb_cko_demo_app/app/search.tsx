import React, { useState } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TouchableOpacity, 
  Image,
  ActivityIndicator,
  FlatList,
  Alert,
  ScrollView,
  Modal,
  Dimensions,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GALLERY_IMAGE_SIZE = (SCREEN_WIDTH - 80) / 3;
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import { useDatabase } from '../providers/DatabaseProvider';
import { useSettings } from '../providers/SettingsProvider';
import { localEmbeddingService } from '../services/local-embedding.service';

interface SearchResult {
  id: string;
  sku?: string;
  type?: string;
  model?: string;
  image_url?: string;
  product_id?: string;
  distance: number | null;
  embedding?: number[];
  [key: string]: any;
}

type SearchState = 'idle' | 'image_selected' | 'generating' | 'searching' | 'results';

const TEST_IMAGE_URL = 'https://i.ebayimg.com/images/g/a9gAAOSwWxZkM1zc/s-l1600.jpg';
const EMBEDDING_API_URL = 'http://184.72.11.73:8000';

interface EmbeddingResponse {
  status: string;
  original_filename?: string;
  saved_as?: string;
  path?: string;
  vector: {
    metadata: Array<{
      embedding: number[];
      frame_num: number;
    }>;
    created: number;
    model: string;
    object: string;
    usage: {
      inference_response_time: number;
    };
  };
}

export default function SearchScreen() {
  const { databaseService, isInitialized } = useDatabase();
  const { useBackupAPI } = useSettings();
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [searchState, setSearchState] = useState<SearchState>('idle');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [embeddingInfo, setEmbeddingInfo] = useState<string>('');
  const [selectedResult, setSelectedResult] = useState<SearchResult | null>(null);
  const [showDetailModal, setShowDetailModal] = useState<boolean>(false);
  const [apiResponse, setApiResponse] = useState<any>(null);
  const [localEmbedding, setLocalEmbedding] = useState<number[] | null>(null);
  const [showJsonModal, setShowJsonModal] = useState<boolean>(false);
  const [resultHistory, setResultHistory] = useState<SearchResult[]>([]);
  const [enlargedImage, setEnlargedImage] = useState<string | null>(null);
  const [useLocalVectorSearch, setUseLocalVectorSearch] = useState<boolean>(false);
  
  // Handler to view a related product (e.g., from required_kit)
  const handleViewRelatedProduct = async (productId: string) => {
    try {
      const product = await databaseService.getDocumentById('products', productId);
      if (product) {
        // Push current result to history before navigating
        if (selectedResult) {
          setResultHistory(prev => [...prev, selectedResult]);
        }
        setSelectedResult({
          id: productId,
          ...product,
          distance: null,
        });
      } else {
        Alert.alert('Not Found', `Product ${productId} not found in local database.`);
      }
    } catch (error) {
      console.error('Error fetching related product:', error);
      Alert.alert('Error', 'Could not load product details.');
    }
  };
  
  // Handler to go back to previous product
  const handleBackToProduct = () => {
    if (resultHistory.length > 0) {
      const previousResult = resultHistory[resultHistory.length - 1];
      setResultHistory(prev => prev.slice(0, -1));
      setSelectedResult(previousResult);
    }
  };
  
  // Close modal and clear history
  const handleCloseModal = () => {
    setShowDetailModal(false);
    setResultHistory([]);
  };
  
  const [clipModelReady, setClipModelReady] = useState<boolean>(false);
  const [clipModelLoading, setClipModelLoading] = useState<boolean>(false);
  const [clipModelError, setClipModelError] = useState<string | null>(null);
  
  // Load local CLIP model on mount (only when in offline mode)
  React.useEffect(() => {
    if (!useBackupAPI && !clipModelReady && !clipModelLoading) {
      setClipModelLoading(true);
      localEmbeddingService.loadModel()
        .then((success) => {
          setClipModelReady(success);
          if (!success) {
            setClipModelError(localEmbeddingService.getLoadError());
          }
        })
        .catch((error) => {
          setClipModelError(String(error));
        })
        .finally(() => {
          setClipModelLoading(false);
        });
    }
  }, [useBackupAPI]);
  
  const getLocalEmbedding = async (imageUri: string): Promise<number[]> => {
    console.log('=== LOCAL CLIP EMBEDDING (on-device) ===');
    console.log('Processing image:', imageUri);
    console.log('Timestamp (cache bust):', Date.now());
    
    // Check if model is ready
    if (!localEmbeddingService.isModelReady()) {
      // Fall back to mock if model not loaded
      console.log('Model not ready, using mock embedding...');
      const embedding = databaseService.generateMockEmbedding(imageUri, 512);
      
      setApiResponse({
        status: 'success',
        src: 'offline-mock',
        model: 'mock-clip (model not loaded)',
        dimensions: embedding.length,
        note: 'Model not available - using mock embedding. Download the CLIP model for real embeddings.',
        vector: {
          metadata: [{ embedding, frame_num: 0 }],
          model: 'mock-fallback',
          object: 'embedding',
        },
      });
      
      return embedding;
    }
    
    try {
      const embedding = await localEmbeddingService.generateEmbedding(imageUri);
      
      console.log('Local embedding dimensions:', embedding.length);
      console.log('First 10 values:', embedding.slice(0, 10));
      
      setApiResponse({
        status: 'success',
        src: 'offline-local',
        model: 'clip-vit-base-patch32 (on-device)',
        dimensions: embedding.length,
        note: 'Generated locally using TensorFlow Lite',
        vector: {
          metadata: [{ embedding, frame_num: 0 }],
          model: 'clip-vit-base-patch32',
          object: 'embedding',
        },
      });
      
      return embedding;
    } catch (error) {
      console.error('Local embedding failed:', error);
      
      // Fall back to mock on error
      const embedding = databaseService.generateMockEmbedding(imageUri, 512);
      
      setApiResponse({
        status: 'partial',
        src: 'offline-mock',
        model: 'mock-clip (inference failed)',
        dimensions: embedding.length,
        error: String(error),
        vector: {
          metadata: [{ embedding, frame_num: 0 }],
          model: 'mock-fallback',
          object: 'embedding',
        },
      });
      
      return embedding;
    }
  };

  const getEmbeddingFromAPI = async (imageUri: string): Promise<number[]> => {
    try {
      if (imageUri.startsWith('http://') || imageUri.startsWith('https://')) {
        console.log('Fetching embedding for URL:', imageUri);
        const response = await fetch(`${EMBEDDING_API_URL}/vectorize-image`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ image_url: imageUri }),
        });
        
        if (!response.ok) {
          throw new Error(`API error: ${response.status}`);
        }
        
        const data: EmbeddingResponse = await response.json();
        setApiResponse(data);
        if (data.status !== 'success' || !data.vector?.metadata?.[0]?.embedding) {
          throw new Error('Invalid API response');
        }
        
        const embedding = data.vector.metadata[0].embedding;
        console.log('=== EMBEDDING FROM URL API ===');
        console.log('Embedding dimensions:', embedding.length);
        console.log('=== FULL EMBEDDING JSON (copy for curl) ===');
        console.log(JSON.stringify({ embedding: embedding, limit: 5 }));
        console.log('=== END EMBEDDING ===');
        
        return embedding;
      } else {
        console.log('Uploading file for embedding:', imageUri);
        const fileInfo = await FileSystem.getInfoAsync(imageUri);
        if (!fileInfo.exists) {
          throw new Error('File not found');
        }

        const formData = new FormData();
        const filename = imageUri.split('/').pop() || 'image.jpg';
        formData.append('file', {
          uri: imageUri,
          type: 'image/jpeg',
          name: filename,
        } as any);

        const response = await fetch(`${EMBEDDING_API_URL}/vectorize-image-upload`, {
          method: 'POST',
          body: formData,
        });
        
        if (!response.ok) {
          throw new Error(`API error: ${response.status}`);
        }
        
        const data: EmbeddingResponse = await response.json();
        setApiResponse(data);
        if (data.status !== 'success' || !data.vector?.metadata?.[0]?.embedding) {
          throw new Error('Invalid API response');
        }
        
        const embedding = data.vector.metadata[0].embedding;
        console.log('=== EMBEDDING FROM FILE UPLOAD API ===');
        console.log('Embedding dimensions:', embedding.length);
        console.log('=== FULL EMBEDDING JSON (copy for curl) ===');
        console.log(JSON.stringify({ embedding: embedding, limit: 5 }));
        console.log('=== END EMBEDDING ===');
        
        return embedding;
      }
    } catch (error) {
      console.error('Embedding API error:', error);
      throw error;
    }
  };

  const pickImage = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    
    if (!permissionResult.granted) {
      Alert.alert('Permission Required', 'Please allow access to your photo library.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setSelectedImage(result.assets[0].uri);
      setSearchState('image_selected');
      setResults([]);
    }
  };

  const takePhoto = async () => {
    const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
    
    if (!permissionResult.granted) {
      Alert.alert('Permission Required', 'Please allow access to your camera.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setSelectedImage(result.assets[0].uri);
      setSearchState('image_selected');
      setResults([]);
    }
  };

  const handleSearch = async () => {
    if (!selectedImage) return;

    try {
      setSearchState('generating');
      
      let embedding: number[];
      
      setApiResponse(null);
      setLocalEmbedding(null);
      
      if (useBackupAPI) {
        // Online mode: Use REST API for embeddings (512 dims)
        setEmbeddingInfo('Calling API for embedding...');
        try {
          embedding = await getEmbeddingFromAPI(selectedImage);
          setEmbeddingInfo(`API Embedding: ${embedding.length} dimensions`);
        } catch (apiError) {
          console.error('API failed, falling back to mock:', apiError);
          Alert.alert('API Error', 'Could not reach embedding API. Using mock embedding.');
          embedding = databaseService.generateMockEmbedding(selectedImage);
          setLocalEmbedding(embedding);
          setEmbeddingInfo(`Mock Embedding: ${embedding.length} dimensions`);
        }
      } else {
        // Offline mode: Use on-device CLIP model (512 dims)
        if (clipModelLoading) {
          setEmbeddingInfo('Loading CLIP model...');
          Alert.alert(
            'Model Loading',
            'The local CLIP model is still loading. Please wait and try again.'
          );
          setSearchState('image_selected');
          return;
        }
        
        if (clipModelError && !clipModelReady) {
          setEmbeddingInfo(`Model error: ${clipModelError}`);
          // Continue anyway - getLocalEmbedding will fall back to mock
        } else if (clipModelReady) {
          setEmbeddingInfo('Generating local CLIP embedding...');
        } else {
          setEmbeddingInfo('Using mock embedding (model not loaded)...');
        }
        
        try {
          embedding = await getLocalEmbedding(selectedImage);
          setLocalEmbedding(embedding);
          const modelType = localEmbeddingService.isModelReady() ? 'Local CLIP' : 'Mock';
          setEmbeddingInfo(`${modelType} Embedding: ${embedding.length} dimensions`);
        } catch (localError) {
          console.error('Local embedding failed:', localError);
          Alert.alert('Local Embedding Error', String(localError));
          setSearchState('image_selected');
          return;
        }
      }
      
      setSearchState('searching');
      
      let searchResults: any[];
      
      if (useLocalVectorSearch) {
        // LOCAL VECTOR SEARCH: Uses CBL vector index with APPROX_VECTOR_DISTANCE
        setEmbeddingInfo(prev => prev + ' → Local CBL Vector Search...');
        try {
          // Ensure vector index exists
          try {
            await databaseService.createVectorIndex();
          } catch (indexError) {
            console.warn('Could not create vector index:', indexError);
          }
          
          searchResults = await databaseService.searchSimilarVectorsLocal(embedding, 10);
          console.log('Local vector search returned:', searchResults.length, 'results');
        } catch (localSearchError: any) {
          console.error('Local vector search failed:', localSearchError);
          Alert.alert(
            'Local Search Failed', 
            `${localSearchError.message || localSearchError}\n\nTry using Server Search instead.`
          );
          setSearchState('image_selected');
          return;
        }
      } else {
        // SERVER-SIDE SEARCH: Hybrid mode (server vector search + local K/V lookup)
        try {
          await databaseService.ensureVectorIndex();
        } catch (indexError) {
          console.warn('Could not ensure vector index:', indexError);
        }
        
        searchResults = await databaseService.searchSimilarVectors(embedding, 10);
      }
      
      setResults(searchResults);
      setSearchState('results');
      
    } catch (error) {
      console.error('Search error:', error);
      Alert.alert('Search Error', String(error));
      setSearchState('image_selected');
    }
  };

  const resetSearch = () => {
    setSelectedImage(null);
    setSearchState('idle');
    setResults([]);
    setEmbeddingInfo('');
  };

  const useTestImage = () => {
    setSelectedImage(TEST_IMAGE_URL);
    setSearchState('image_selected');
    setResults([]);
  };

  const handleResultPress = (item: SearchResult) => {
    setSelectedResult(item);
    setShowDetailModal(true);
  };

  const renderResult = ({ item, index }: { item: SearchResult; index: number }) => {
    // Get first available image from images array or image_url
    const itemImage = item.images?.[0] || item.image_url;
    const itemName = item.name || item.model;
    const itemSku = item.sku || item.product_id || item.id;
    
    return (
      <TouchableOpacity 
        style={styles.resultCard} 
        onPress={() => handleResultPress(item)}
      >
        <View style={styles.resultRank}>
          <Text style={styles.resultRankText}>#{index + 1}</Text>
        </View>
        {itemImage ? (
          <Image source={{ uri: itemImage }} style={styles.resultImage} />
        ) : (
          <View style={styles.resultImagePlaceholder}>
            <Text style={styles.resultImagePlaceholderText}>🔧</Text>
          </View>
        )}
        <View style={styles.resultInfo}>
          {itemName && (
            <Text style={styles.resultName} numberOfLines={2}>{itemName}</Text>
          )}
          <Text style={styles.resultSku} numberOfLines={1}>{itemSku}</Text>
          {item.type && typeof item.type === 'string' && (
            <Text style={styles.resultMeta}>{item.type}</Text>
          )}
          {item.distance != null && (
            <Text style={styles.resultDistance}>
              Similarity: {((1 - item.distance) * 100).toFixed(1)}%
            </Text>
          )}
        </View>
        <Text style={styles.resultArrow}>›</Text>
      </TouchableOpacity>
    );
  };

  if (!isInitialized) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#ea2328" />
        <Text style={styles.loadingText}>Initializing...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Visual Search</Text>
          <Text style={styles.subtitle}>Snap a photo to find matching parts</Text>
        </View>

        {/* Image Preview */}
        <View style={styles.imageContainer}>
          {selectedImage ? (
            <Image source={{ uri: selectedImage }} style={styles.previewImage} />
          ) : (
            <View style={styles.placeholderImage}>
              <Text style={styles.placeholderIcon}>📷</Text>
              <Text style={styles.placeholderText}>No image selected</Text>
            </View>
          )}
        </View>

        {/* Action Buttons */}
        {searchState === 'idle' || searchState === 'image_selected' ? (
          <>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.actionButton} onPress={takePhoto}>
                <Text style={styles.actionButtonIcon}>📷</Text>
                <Text style={styles.actionButtonText}>Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionButton} onPress={pickImage}>
                <Text style={styles.actionButtonIcon}>🖼️</Text>
                <Text style={styles.actionButtonText}>Gallery</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.testImageButton} onPress={useTestImage}>
              <Text style={styles.testImageButtonText}>🔧 Use Test Image (Disposal Coupling)</Text>
            </TouchableOpacity>
          </>
        ) : null}

        {/* Status */}
        {embeddingInfo ? (
          <View style={styles.statusContainer}>
            <Text style={styles.statusText}>{embeddingInfo}</Text>
            {apiResponse && (
              <TouchableOpacity onPress={() => setShowJsonModal(true)}>
                <Text style={styles.viewJsonLink}>View API Response</Text>
              </TouchableOpacity>
            )}
            {localEmbedding && !apiResponse && (
              <TouchableOpacity onPress={() => setShowJsonModal(true)}>
                <Text style={styles.viewJsonLink}>View Embedding</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}

        {/* Search Mode Toggle */}
        {searchState === 'image_selected' && (
          <View style={styles.searchModeContainer}>
            <Text style={styles.searchModeLabel}>Search Mode:</Text>
            <View style={styles.searchModeToggle}>
              <TouchableOpacity 
                style={[
                  styles.searchModeButton, 
                  !useLocalVectorSearch && styles.searchModeButtonActive
                ]}
                onPress={() => setUseLocalVectorSearch(false)}
              >
                <Text style={[
                  styles.searchModeButtonText,
                  !useLocalVectorSearch && styles.searchModeButtonTextActive
                ]}>🌐 Server</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[
                  styles.searchModeButton, 
                  useLocalVectorSearch && styles.searchModeButtonActive
                ]}
                onPress={() => setUseLocalVectorSearch(true)}
              >
                <Text style={[
                  styles.searchModeButtonText,
                  useLocalVectorSearch && styles.searchModeButtonTextActive
                ]}>📱 Local CBL</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.searchModeHint}>
              {useLocalVectorSearch 
                ? 'Uses APPROX_VECTOR_DISTANCE on local CBL index' 
                : 'Uses server-side vector search + local lookup'}
            </Text>
          </View>
        )}

        {/* Search Button */}
        {searchState === 'image_selected' && (
          <TouchableOpacity 
            style={[
              styles.searchButton,
              useLocalVectorSearch && styles.searchButtonLocal
            ]} 
            onPress={handleSearch}
          >
            <Text style={styles.searchButtonText}>
              {useLocalVectorSearch ? '📱 Search Local CBL' : '🔍 Find Matching Parts'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Loading */}
        {(searchState === 'generating' || searchState === 'searching') && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#ea2328" />
            <Text style={styles.loadingText}>
              {searchState === 'generating' 
                ? (useBackupAPI ? 'Getting embedding from API...' : 'Generating embedding...')
                : 'Searching...'}
            </Text>
          </View>
        )}

        {/* Results */}
        {searchState === 'results' && (
          <View style={styles.resultsContainer}>
            <View style={styles.resultsHeader}>
              <Text style={styles.resultsTitle}>
                {results.length > 0 ? `Found ${results.length} matches` : 'No matches found'}
              </Text>
              <TouchableOpacity onPress={resetSearch}>
                <Text style={styles.resetButton}>New Search</Text>
              </TouchableOpacity>
            </View>
            
            {results.length > 0 ? (
              <FlatList
                data={results}
                renderItem={renderResult}
                keyExtractor={(item, index) => item.id || `result-${index}`}
                scrollEnabled={false}
              />
            ) : (
              <View style={styles.noResults}>
                <Text style={styles.noResultsText}>No matching parts found</Text>
                <Text style={styles.noResultsSubtext}>Try a different image</Text>
              </View>
            )}
          </View>
        )}

      </ScrollView>

      {/* Item Detail Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={showDetailModal}
        onRequestClose={handleCloseModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              {resultHistory.length > 0 ? (
                <TouchableOpacity onPress={handleBackToProduct} style={styles.backButton}>
                  <Text style={styles.backButtonText}>‹ Back</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.backButtonPlaceholder} />
              )}
              <Text style={styles.modalTitle}>Item Details</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.closeButton}>✕</Text>
              </TouchableOpacity>
            </View>
            
            {selectedResult && (
              <ScrollView style={styles.detailScroll} showsVerticalScrollIndicator={false}>
                {/* Product Name */}
                <Text style={styles.detailName}>
                  {selectedResult.name || selectedResult.sku || selectedResult.model || selectedResult.id}
                </Text>
                
                {/* Category / Type Badges */}
                <View style={styles.tagContainer}>
                  {selectedResult.type && typeof selectedResult.type === 'string' && (
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryBadgeText}>{selectedResult.type}</Text>
                    </View>
                  )}
                  {selectedResult.category && typeof selectedResult.category === 'string' && (
                    <View style={[styles.categoryBadge, styles.categoryBadgeSecondary]}>
                      <Text style={styles.categoryBadgeTextSecondary}>{selectedResult.category}</Text>
                    </View>
                  )}
                </View>

                {/* Images Gallery */}
                {(selectedResult.images?.length > 0 || selectedResult.image_url) && (
                  <View style={styles.specsSection}>
                    <Text style={styles.specsSectionTitle}>Images (tap to enlarge)</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imagesScroll}>
                      {selectedResult.images?.map((imageUrl: string, index: number) => (
                        <TouchableOpacity key={index} onPress={() => setEnlargedImage(imageUrl)}>
                          <Image
                            source={{ uri: imageUrl }}
                            style={styles.galleryImage}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      )) || (
                        selectedResult.image_url && (
                          <TouchableOpacity onPress={() => setEnlargedImage(selectedResult.image_url!)}>
                            <Image
                              source={{ uri: selectedResult.image_url }}
                              style={styles.galleryImage}
                              resizeMode="cover"
                            />
                          </TouchableOpacity>
                        )
                      )}
                    </ScrollView>
                  </View>
                )}

                {/* Description */}
                {selectedResult.description && (
                  <View style={styles.specsSection}>
                    <Text style={styles.specsSectionTitle}>Description</Text>
                    <Text style={styles.descriptionText}>{selectedResult.description}</Text>
                  </View>
                )}

                {/* Specifications */}
                {selectedResult.specs && Object.keys(selectedResult.specs).length > 0 && (
                  <View style={styles.specsSection}>
                    <Text style={styles.specsSectionTitle}>Specifications</Text>
                    {Object.entries(selectedResult.specs).map(([key, value]) => {
                      const displayValue = typeof value === 'object' && value !== null 
                        ? JSON.stringify(value) 
                        : String(value);
                      return (
                        <View key={key} style={styles.specRow}>
                          <Text style={styles.specLabel}>{key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</Text>
                          <Text style={styles.specValue}>{displayValue}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Required Kit */}
                {selectedResult.required_kit && selectedResult.required_kit.length > 0 && (
                  <View style={styles.specsSection}>
                    <Text style={styles.specsSectionTitle}>Required Kit</Text>
                    {selectedResult.required_kit.map((kitItem: any, index: number) => {
                      const displayText = typeof kitItem === 'object' && kitItem !== null
                        ? (kitItem.target_sku || kitItem.sku || kitItem.id || JSON.stringify(kitItem))
                        : String(kitItem);
                      const productId = typeof kitItem === 'object' && kitItem !== null
                        ? (kitItem.target_sku || kitItem.sku || kitItem.id)
                        : kitItem;
                      return (
                        <TouchableOpacity 
                          key={index} 
                          style={styles.relatedProductRow}
                          onPress={() => productId && handleViewRelatedProduct(productId)}
                        >
                          <Text style={styles.relatedProductText}>{displayText}</Text>
                          <Text style={styles.relatedProductArrow}>›</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
                
                {/* Search Info */}
                <View style={styles.specsSection}>
                  <Text style={styles.specsSectionTitle}>Search Info</Text>
                  {selectedResult.sku && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>SKU</Text>
                      <Text style={styles.specValue}>{selectedResult.sku}</Text>
                    </View>
                  )}
                  {selectedResult.distance != null && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>Similarity</Text>
                      <Text style={styles.specValue}>{((1 - selectedResult.distance) * 100).toFixed(1)}%</Text>
                    </View>
                  )}
                  {selectedResult.distance != null && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>Distance</Text>
                      <Text style={styles.specValue}>{selectedResult.distance.toFixed(4)}</Text>
                    </View>
                  )}
                </View>
                
                {/* Document ID */}
                <View style={styles.specsSection}>
                  <Text style={styles.specsSectionTitle}>Document ID</Text>
                  <Text style={styles.detailDocId}>{selectedResult.id}</Text>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* JSON Response Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={showJsonModal}
        onRequestClose={() => setShowJsonModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.jsonModalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {apiResponse ? 'API Response' : 'Local Embedding'}
              </Text>
              <TouchableOpacity onPress={() => setShowJsonModal(false)}>
                <Text style={styles.closeButton}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.jsonScroll}>
              <Text style={styles.jsonText}>
                {apiResponse 
                  ? JSON.stringify(apiResponse, null, 2) 
                  : localEmbedding 
                    ? JSON.stringify({ 
                        type: 'local_embedding',
                        dimensions: localEmbedding.length,
                        embedding: localEmbedding 
                      }, null, 2)
                    : 'No data'}
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Enlarged Image Modal */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={!!enlargedImage}
        onRequestClose={() => setEnlargedImage(null)}
      >
        <TouchableOpacity 
          style={styles.enlargedImageOverlay} 
          activeOpacity={1}
          onPress={() => setEnlargedImage(null)}
        >
          <View style={styles.enlargedImageContainer}>
            {enlargedImage && (
              <Image
                source={{ uri: enlargedImage }}
                style={styles.enlargedImage}
                resizeMode="contain"
              />
            )}
            <Text style={styles.enlargedImageHint}>Tap anywhere to close</Text>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
  },
  header: {
    marginBottom: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
  },
  modeIndicator: {
    borderRadius: 8,
    padding: 10,
    marginBottom: 16,
    alignItems: 'center',
  },
  modeOnline: {
    backgroundColor: '#d4edda',
  },
  modeOffline: {
    backgroundColor: '#fff3cd',
  },
  modeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  modelStatus: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
  imageContainer: {
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  previewImage: {
    width: '100%',
    height: 250,
    resizeMode: 'cover',
  },
  placeholderImage: {
    width: '100%',
    height: 250,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#e8e8e8',
  },
  placeholderIcon: {
    fontSize: 48,
    marginBottom: 8,
  },
  placeholderText: {
    fontSize: 16,
    color: '#999',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  actionButton: {
    flex: 1,
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  actionButtonIcon: {
    fontSize: 24,
    marginBottom: 4,
  },
  actionButtonText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
  },
  testImageButton: {
    backgroundColor: '#f0f0f0',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 16,
  },
  testImageButtonText: {
    fontSize: 14,
    color: '#666',
  },
  statusContainer: {
    backgroundColor: '#e7f3ff',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    alignItems: 'center',
  },
  statusText: {
    fontSize: 14,
    color: '#0d6efd',
  },
  viewJsonLink: {
    fontSize: 13,
    color: '#ea2328',
    marginTop: 6,
    textDecorationLine: 'underline',
  },
  searchModeContainer: {
    backgroundColor: '#f8f9fa',
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  searchModeLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  searchModeToggle: {
    flexDirection: 'row',
    backgroundColor: '#e9ecef',
    borderRadius: 8,
    padding: 4,
  },
  searchModeButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    alignItems: 'center',
  },
  searchModeButtonActive: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  searchModeButtonText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  searchModeButtonTextActive: {
    color: '#ea2328',
    fontWeight: '600',
  },
  searchModeHint: {
    fontSize: 11,
    color: '#888',
    marginTop: 8,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  searchButton: {
    backgroundColor: '#ea2328',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 20,
  },
  searchButtonLocal: {
    backgroundColor: '#28a745',
  },
  searchButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  resultsContainer: {
    marginTop: 8,
  },
  resultsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  resultsTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  resetButton: {
    fontSize: 14,
    color: '#ea2328',
    fontWeight: '500',
  },
  resultCard: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
    alignItems: 'center',
  },
  resultRank: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#ea2328',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  resultRankText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 12,
  },
  resultImage: {
    width: 50,
    height: 50,
    borderRadius: 8,
    marginRight: 12,
    backgroundColor: '#f0f0f0',
  },
  resultImagePlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 8,
    marginRight: 12,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  resultImagePlaceholderText: {
    fontSize: 24,
  },
  resultInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  resultName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  resultSku: {
    fontSize: 12,
    color: '#666',
    fontFamily: 'monospace',
    marginTop: 2,
  },
  resultArrow: {
    fontSize: 24,
    color: '#ccc',
    marginLeft: 8,
  },
  resultMeta: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  resultDistance: {
    fontSize: 12,
    color: '#28a745',
    marginTop: 2,
    fontWeight: '500',
  },
  noResults: {
    padding: 32,
    alignItems: 'center',
  },
  noResultsText: {
    fontSize: 16,
    color: '#666',
    marginBottom: 4,
  },
  noResultsSubtext: {
    fontSize: 14,
    color: '#999',
  },
  noteContainer: {
    backgroundColor: '#fff3cd',
    padding: 12,
    borderRadius: 8,
    marginTop: 20,
  },
  noteText: {
    fontSize: 12,
    color: '#856404',
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    paddingBottom: 40,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  closeButton: {
    fontSize: 24,
    color: '#999',
    padding: 4,
  },
  backButton: {
    padding: 4,
  },
  backButtonText: {
    fontSize: 16,
    color: '#ea2328',
    fontWeight: '600',
  },
  backButtonPlaceholder: {
    width: 50,
  },
  detailScroll: {
    padding: 16,
  },
  detailMainImage: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    backgroundColor: '#f0f0f0',
    marginBottom: 16,
  },
  detailName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  tagContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  categoryBadge: {
    backgroundColor: '#ea2328',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  categoryBadgeSecondary: {
    backgroundColor: '#f0f0f0',
  },
  categoryBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  categoryBadgeTextSecondary: {
    color: '#666',
    fontSize: 12,
    fontWeight: '600',
  },
  imagesScroll: {
    marginHorizontal: -4,
  },
  galleryImage: {
    width: GALLERY_IMAGE_SIZE,
    height: GALLERY_IMAGE_SIZE,
    borderRadius: 8,
    marginHorizontal: 4,
    backgroundColor: '#f0f0f0',
  },
  specsSection: {
    backgroundColor: '#f8f8f8',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  specsSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ea2328',
    marginBottom: 12,
    textTransform: 'uppercase',
  },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
  },
  specLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  specValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 1,
    textAlign: 'right',
  },
  detailDocId: {
    fontSize: 12,
    color: '#999',
    fontFamily: 'monospace',
    marginTop: 8,
  },
  descriptionText: {
    fontSize: 14,
    color: '#333',
    lineHeight: 20,
  },
  relatedProductRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
  },
  relatedProductText: {
    fontSize: 14,
    color: '#ea2328',
    fontWeight: '500',
    flex: 1,
  },
  relatedProductArrow: {
    fontSize: 20,
    color: '#ea2328',
    marginLeft: 8,
  },
  jsonModalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    paddingBottom: 40,
  },
  jsonScroll: {
    padding: 16,
  },
  jsonText: {
    fontSize: 12,
    fontFamily: 'monospace',
    color: '#333',
    lineHeight: 18,
  },
  enlargedImageOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  enlargedImageContainer: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  enlargedImage: {
    width: '100%',
    height: '80%',
  },
  enlargedImageHint: {
    color: '#fff',
    fontSize: 14,
    marginTop: 20,
    opacity: 0.7,
  },
});
