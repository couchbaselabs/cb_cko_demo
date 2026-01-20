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
// TODO: Enable when expo-file-system is updated to support react-native-executorch
// import { useImageEmbeddings, CLIP_VIT_BASE_PATCH32_IMAGE } from 'react-native-executorch';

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
  
  // Mock CLIP model state for offline mode (until react-native-executorch deps are fixed)
  const clipModel = { isReady: true, downloadProgress: 1 };
  
  const getLocalEmbedding = async (imageUri: string): Promise<number[]> => {
    console.log('=== LOCAL MOCK EMBEDDING (CLIP simulation) ===');
    console.log('Processing image:', imageUri);
    
    // Generate deterministic mock embedding based on image URI
    // This simulates what CLIP would produce (512 dimensions)
    const embedding = databaseService.generateMockEmbedding(imageUri, 512);
    
    console.log('Local embedding dimensions:', embedding.length);
    console.log('First 10 values:', embedding.slice(0, 10));
    
    // Set API response for display (offline format)
    setApiResponse({
      status: 'success',
      src: 'offline',
      model: 'mock-clip-vit-base-patch32',
      dimensions: embedding.length,
      note: 'Simulated embedding - react-native-executorch pending expo-file-system update',
      vector: {
        metadata: [{
          embedding: embedding,
          frame_num: 0,
        }],
        model: 'mock-clip-vit-base-patch32',
        object: 'embedding',
      },
    });
    
    return embedding;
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
        // Online mode: Use REST API for embeddings (1536 dims)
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
        if (!clipModel.isReady) {
          const progress = Math.round(clipModel.downloadProgress * 100);
          setEmbeddingInfo(`Downloading CLIP model... ${progress}%`);
          Alert.alert(
            'Model Loading',
            `CLIP model is ${clipModel.downloadProgress < 1 ? `downloading (${progress}%)` : 'loading'}. Please wait and try again.`
          );
          setSearchState('image_selected');
          return;
        }
        
        setEmbeddingInfo('Generating local CLIP embedding...');
        try {
          embedding = await getLocalEmbedding(selectedImage);
          setLocalEmbedding(embedding);
          setEmbeddingInfo(`Local CLIP Embedding: ${embedding.length} dimensions`);
        } catch (localError) {
          console.error('Local embedding failed:', localError);
          Alert.alert('Local Embedding Error', String(localError));
          setSearchState('image_selected');
          return;
        }
      }
      
      setSearchState('searching');
      
      try {
        await databaseService.ensureVectorIndex();
      } catch (indexError) {
        console.warn('Could not ensure vector index:', indexError);
      }
      
      const searchResults = await databaseService.searchSimilarVectors(embedding, 10);
      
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
    const itemImage = item.image_url;
    const itemName = item.sku || item.model || item.id;
    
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
          <Text style={styles.resultName} numberOfLines={2}>{itemName}</Text>
          {item.type && (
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

        {/* Mode Indicator */}
        <View style={[styles.modeIndicator, useBackupAPI ? styles.modeOnline : styles.modeOffline]}>
          <Text style={styles.modeText}>
            {useBackupAPI 
              ? '🌐 Online Mode' 
              : '📱 Offline Mode'}
          </Text>
          {!useBackupAPI && (
            <Text style={styles.modelStatus}>
              {clipModel.isReady 
                ? '✅ CLIP Model Ready' 
                : clipModel.downloadProgress < 1
                  ? `⏳ Downloading: ${Math.round(clipModel.downloadProgress * 100)}%`
                  : '⏳ Loading model...'}
            </Text>
          )}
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

        {/* Search Button */}
        {searchState === 'image_selected' && (
          <TouchableOpacity style={styles.searchButton} onPress={handleSearch}>
            <Text style={styles.searchButtonText}>🔍 Find Matching Parts</Text>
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

        {/* Note about mode */}
        <View style={styles.noteContainer}>
          <Text style={styles.noteText}>
            {useBackupAPI 
              ? '🌐 Online: Embeddings via REST API → Vector search in Couchbase Lite'
              : '📱 Offline: Local embeddings → Vector search in Couchbase Lite'}
          </Text>
        </View>
      </ScrollView>

      {/* Item Detail Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={showDetailModal}
        onRequestClose={() => setShowDetailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Item Details</Text>
              <TouchableOpacity onPress={() => setShowDetailModal(false)}>
                <Text style={styles.closeButton}>✕</Text>
              </TouchableOpacity>
            </View>
            
            {selectedResult && (
              <ScrollView style={styles.detailScroll} showsVerticalScrollIndicator={false}>
                {/* Image */}
                {selectedResult.image_url && (
                  <Image 
                    source={{ uri: selectedResult.image_url }} 
                    style={styles.detailMainImage}
                    resizeMode="contain"
                  />
                )}
                
                {/* Name/SKU */}
                <Text style={styles.detailName}>
                  {selectedResult.sku || selectedResult.model || selectedResult.id}
                </Text>
                
                {/* Type Badge */}
                {selectedResult.type && (
                  <View style={styles.categoryBadge}>
                    <Text style={styles.categoryBadgeText}>{selectedResult.type}</Text>
                  </View>
                )}
                
                {/* Info Section */}
                <View style={styles.specsSection}>
                  <Text style={styles.specsSectionTitle}>Information</Text>
                  {selectedResult.sku && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>SKU</Text>
                      <Text style={styles.specValue}>{selectedResult.sku}</Text>
                    </View>
                  )}
                  {selectedResult.model && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>Model</Text>
                      <Text style={styles.specValue}>{selectedResult.model}</Text>
                    </View>
                  )}
                  {selectedResult.type && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>Type</Text>
                      <Text style={styles.specValue}>{selectedResult.type}</Text>
                    </View>
                  )}
                  {selectedResult.embedding && (
                    <View style={styles.specRow}>
                      <Text style={styles.specLabel}>Embedding</Text>
                      <Text style={styles.specValue}>{selectedResult.embedding.length} dims</Text>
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
                <Text style={styles.detailDocId}>ID: {selectedResult.id}</Text>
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
  searchButton: {
    backgroundColor: '#ea2328',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 20,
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
  categoryBadge: {
    backgroundColor: '#ea2328',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    alignSelf: 'flex-start',
    marginBottom: 16,
  },
  categoryBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  imageGallery: {
    marginBottom: 16,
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
});
