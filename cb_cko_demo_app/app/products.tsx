import React, { useEffect, useState, useCallback } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  FlatList, 
  ActivityIndicator, 
  TouchableOpacity,
  Modal,
  ScrollView,
  Image,
  Dimensions,
} from 'react-native';
import { useDatabase } from '../providers/DatabaseProvider';

interface Product {
  id: string;
  name?: string;
  category?: string;
  doc_type?: string;
  images?: string[];
  specs?: Record<string, any>;
  [key: string]: any;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const IMAGE_SIZE = (SCREEN_WIDTH - 64) / 3;

export default function ProductsScreen() {
  const { databaseService, isInitialized } = useDatabase();
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [enlargedImage, setEnlargedImage] = useState<string | null>(null);

  const fetchProducts = useCallback(async () => {
    if (!isInitialized) return;

    setIsLoading(true);
    try {
      const docs = await databaseService.getProductDocuments(100);
      setProducts(docs);
    } catch (error) {
      console.error('Error fetching products:', error);
    } finally {
      setIsLoading(false);
    }
  }, [databaseService, isInitialized]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleProductPress = (product: Product) => {
    setSelectedProduct(product);
    setModalVisible(true);
  };

  const renderProductItem = ({ item }: { item: Product }) => {
    const name = item.name || item.title || item.id;
    const category = item.category || item.doc_type || '';
    const firstImage = item.images?.[0];
    
    return (
      <TouchableOpacity 
        style={styles.productItem} 
        onPress={() => handleProductPress(item)}
      >
        <View style={styles.productRow}>
          {firstImage && (
            <Image 
              source={{ uri: firstImage }} 
              style={styles.thumbnailImage}
              resizeMode="cover"
            />
          )}
          <View style={styles.productInfo}>
            <Text style={styles.productName} numberOfLines={2}>{name}</Text>
            {category ? (
              <Text style={styles.productCategory} numberOfLines={1}>
                {category}
              </Text>
            ) : null}
            <Text style={styles.productId}>{item.id}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const formatSpecValue = (value: any): string => {
    if (value === null || value === undefined) return '-';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'number') {
      if (value % 1 !== 0) return value.toFixed(2);
      return value.toString();
    }
    return String(value);
  };

  const formatSpecLabel = (key: string): string => {
    return key
      .replace(/_/g, ' ')
      .replace(/([A-Z])/g, ' $1')
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
      .trim();
  };

  const renderNestedValue = (value: any, depth: number = 0): React.ReactNode => {
    if (value === null || value === undefined) {
      return <Text style={styles.nestedValue}>-</Text>;
    }
    
    if (Array.isArray(value)) {
      if (value.length === 0) {
        return <Text style={styles.nestedValue}>Empty list</Text>;
      }
      return (
        <View style={[styles.nestedContainer, depth > 0 && styles.nestedIndent]}>
          {value.map((item, index) => (
            <View key={index} style={styles.arrayItem}>
              <View style={styles.bulletPoint} />
              {typeof item === 'object' && item !== null ? (
                renderNestedValue(item, depth + 1)
              ) : (
                <Text style={styles.nestedValue}>{formatSpecValue(item)}</Text>
              )}
            </View>
          ))}
        </View>
      );
    }
    
    if (typeof value === 'object') {
      const entries = Object.entries(value);
      if (entries.length === 0) {
        return <Text style={styles.nestedValue}>Empty</Text>;
      }
      return (
        <View style={[styles.nestedContainer, depth > 0 && styles.nestedIndent]}>
          {entries.map(([key, val]) => (
            <View key={key} style={styles.nestedRow}>
              <Text style={styles.nestedLabel}>{formatSpecLabel(key)}</Text>
              {typeof val === 'object' && val !== null ? (
                renderNestedValue(val, depth + 1)
              ) : (
                <Text style={styles.nestedValue}>{formatSpecValue(val)}</Text>
              )}
            </View>
          ))}
        </View>
      );
    }
    
    return <Text style={styles.nestedValue}>{formatSpecValue(value)}</Text>;
  };

  const renderDocumentDetail = () => {
    if (!selectedProduct) return null;
    
    const { id, name, category, doc_type, images, specs, ...otherFields } = selectedProduct;
    
    return (
      <ScrollView style={styles.detailContainer} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <Text style={styles.detailTitle}>{name || id}</Text>
        
        {/* Category / Type */}
        {(category || doc_type) && (
          <View style={styles.tagContainer}>
            {doc_type && (
              <View style={styles.tag}>
                <Text style={styles.tagText}>{doc_type}</Text>
              </View>
            )}
            {category && (
              <View style={[styles.tag, styles.tagSecondary]}>
                <Text style={styles.tagTextSecondary}>{category}</Text>
              </View>
            )}
          </View>
        )}

        {/* Images Gallery */}
        {images && images.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Images (tap to enlarge)</Text>
            <ScrollView 
              horizontal 
              showsHorizontalScrollIndicator={false}
              style={styles.imagesScroll}
            >
              {images.map((imageUrl, index) => (
                <TouchableOpacity key={index} onPress={() => setEnlargedImage(imageUrl)}>
                  <Image
                    source={{ uri: imageUrl }}
                    style={styles.galleryImage}
                    resizeMode="cover"
                  />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Specs */}
        {specs && Object.keys(specs).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Specifications</Text>
            <View style={styles.specsContainer}>
              {Object.entries(specs).map(([key, value]) => (
                <View key={key} style={styles.specRow}>
                  <Text style={styles.specLabel}>{formatSpecLabel(key)}</Text>
                  <Text style={styles.specValue}>{formatSpecValue(value)}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Other Fields */}
        {Object.keys(otherFields).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Additional Info</Text>
            <View style={styles.specsContainer}>
              {Object.entries(otherFields).map(([key, value]) => {
                if (typeof value === 'object' && value !== null) {
                  return (
                    <View key={key} style={styles.detailRow}>
                      <Text style={styles.nestedSectionLabel}>{formatSpecLabel(key)}</Text>
                      {renderNestedValue(value)}
                    </View>
                  );
                }
                return (
                  <View key={key} style={styles.specRow}>
                    <Text style={styles.specLabel}>{formatSpecLabel(key)}</Text>
                    <Text style={styles.specValue}>{formatSpecValue(value)}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Document ID */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Document ID</Text>
          <Text style={styles.docId}>{id}</Text>
        </View>
      </ScrollView>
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
      <View style={styles.header}>
        <Text style={styles.title}>Products Collection</Text>
        <Text style={styles.subtitle}>{products.length} documents</Text>
      </View>

      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#ea2328" />
        </View>
      ) : products.length === 0 ? (
        <View style={styles.centerContainer}>
          <Text style={styles.emptyText}>No products found</Text>
          <Text style={styles.emptySubtext}>Pull data from server to populate</Text>
        </View>
      ) : (
        <FlatList
          data={products}
          renderItem={renderProductItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
        />
      )}

      <TouchableOpacity style={styles.refreshButton} onPress={fetchProducts}>
        <Text style={styles.buttonText}>Refresh</Text>
      </TouchableOpacity>

      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Product Details</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Text style={styles.closeButton}>✕</Text>
              </TouchableOpacity>
            </View>
            {renderDocumentDetail()}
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
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    backgroundColor: '#fff',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
  },
  emptyText: {
    fontSize: 18,
    color: '#666',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#999',
  },
  listContent: {
    padding: 12,
  },
  productItem: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumbnailImage: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: '#f0f0f0',
    marginRight: 12,
  },
  productInfo: {
    flex: 1,
  },
  productName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  productCategory: {
    fontSize: 13,
    color: '#666',
    marginBottom: 4,
  },
  productId: {
    fontSize: 10,
    color: '#999',
    fontFamily: 'monospace',
  },
  refreshButton: {
    backgroundColor: '#ea2328',
    margin: 16,
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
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
  detailContainer: {
    padding: 16,
  },
  detailTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  tagContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
  },
  tag: {
    backgroundColor: '#ea2328',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginRight: 8,
    marginBottom: 4,
  },
  tagText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  tagSecondary: {
    backgroundColor: '#f0f0f0',
  },
  tagTextSecondary: {
    color: '#666',
    fontSize: 12,
    fontWeight: '500',
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ea2328',
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  imagesScroll: {
    marginHorizontal: -4,
  },
  galleryImage: {
    width: IMAGE_SIZE,
    height: IMAGE_SIZE,
    borderRadius: 8,
    marginHorizontal: 4,
    backgroundColor: '#f0f0f0',
  },
  specsContainer: {
    backgroundColor: '#f8f8f8',
    borderRadius: 8,
    padding: 12,
  },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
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
  detailRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
  },
  nestedSectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ea2328',
    marginBottom: 8,
  },
  nestedContainer: {
    marginTop: 4,
  },
  nestedIndent: {
    marginLeft: 12,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#e0e0e0',
  },
  nestedRow: {
    marginBottom: 8,
  },
  nestedLabel: {
    fontSize: 13,
    color: '#666',
    marginBottom: 2,
  },
  nestedValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  arrayItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  bulletPoint: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#ea2328',
    marginRight: 10,
    marginTop: 6,
  },
  docId: {
    fontSize: 12,
    color: '#999',
    fontFamily: 'monospace',
    backgroundColor: '#f0f0f0',
    padding: 8,
    borderRadius: 4,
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
