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

interface VectorDoc {
  id: string;
  sku?: string;
  type?: string;
  model?: string;
  image_url?: string;
  embedding?: number[];
  [key: string]: any;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function VectorsScreen() {
  const { databaseService, isInitialized } = useDatabase();
  const [vectors, setVectors] = useState<VectorDoc[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedVector, setSelectedVector] = useState<VectorDoc | null>(null);
  const [modalVisible, setModalVisible] = useState<boolean>(false);

  const fetchVectors = useCallback(async () => {
    if (!isInitialized) return;

    setIsLoading(true);
    try {
      const docs = await databaseService.getVectorDocuments(100);
      setVectors(docs);
    } catch (error) {
      console.error('Error fetching vectors:', error);
    } finally {
      setIsLoading(false);
    }
  }, [databaseService, isInitialized]);

  useEffect(() => {
    fetchVectors();
  }, [fetchVectors]);

  const handleVectorPress = (vector: VectorDoc) => {
    setSelectedVector(vector);
    setModalVisible(true);
  };

  const getVectorPreview = (item: VectorDoc): string => {
    const vectorField = item.embedding || item.vector || item.embeddings;
    if (Array.isArray(vectorField)) {
      const preview = vectorField.slice(0, 3).map(v => v.toFixed(4)).join(', ');
      return `[${preview}, ... (${vectorField.length} dims)]`;
    }
    return 'No vector data';
  };

  const renderVectorItem = ({ item }: { item: VectorDoc }) => {
    const name = item.sku || item.name || item.id;
    const type = item.type || '';
    
    return (
      <TouchableOpacity 
        style={styles.vectorItem} 
        onPress={() => handleVectorPress(item)}
      >
        <View style={styles.vectorRow}>
          {item.image_url && (
            <Image 
              source={{ uri: item.image_url }} 
              style={styles.thumbnailImage}
              resizeMode="cover"
            />
          )}
          <View style={styles.vectorInfo}>
            <Text style={styles.vectorName} numberOfLines={2}>{name}</Text>
            {type ? (
              <Text style={styles.vectorType}>{type}</Text>
            ) : null}
            <Text style={styles.vectorPreview} numberOfLines={1}>
              {getVectorPreview(item)}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const formatLabel = (key: string): string => {
    return key
      .replace(/_/g, ' ')
      .replace(/([A-Z])/g, ' $1')
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
      .trim();
  };

  const renderDocumentDetail = () => {
    if (!selectedVector) return null;
    
    const { id, sku, type, model, image_url, embedding, ...otherFields } = selectedVector;
    const embeddingArray = embedding || selectedVector.vector || selectedVector.embeddings;
    
    return (
      <ScrollView style={styles.detailContainer} showsVerticalScrollIndicator={false}>
        {/* Image */}
        {image_url && (
          <View style={styles.section}>
            <Image
              source={{ uri: image_url }}
              style={styles.detailImage}
              resizeMode="contain"
            />
          </View>
        )}

        {/* Basic Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Vector Info</Text>
          <View style={styles.infoContainer}>
            {sku && (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>SKU</Text>
                <Text style={styles.infoValue}>{sku}</Text>
              </View>
            )}
            {type && (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Type</Text>
                <Text style={styles.infoValue}>{type}</Text>
              </View>
            )}
            {model && (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Model</Text>
                <Text style={styles.infoValue}>{model}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Embedding */}
        {embeddingArray && Array.isArray(embeddingArray) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Embedding Vector</Text>
            <View style={styles.embeddingContainer}>
              <View style={styles.embeddingStats}>
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>{embeddingArray.length}</Text>
                  <Text style={styles.statLabel}>Dimensions</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>
                    {Math.min(...embeddingArray).toFixed(3)}
                  </Text>
                  <Text style={styles.statLabel}>Min</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>
                    {Math.max(...embeddingArray).toFixed(3)}
                  </Text>
                  <Text style={styles.statLabel}>Max</Text>
                </View>
              </View>
              <Text style={styles.embeddingPreview}>
                [{embeddingArray.slice(0, 8).map(v => v.toFixed(4)).join(', ')}, ...]
              </Text>
            </View>
          </View>
        )}

        {/* Other Fields */}
        {Object.keys(otherFields).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Additional Info</Text>
            <View style={styles.infoContainer}>
              {Object.entries(otherFields).map(([key, value]) => {
                if (key === 'vector' || key === 'embeddings') return null;
                if (Array.isArray(value) && value.length > 10) {
                  return (
                    <View key={key} style={styles.infoRow}>
                      <Text style={styles.infoLabel}>{formatLabel(key)}</Text>
                      <Text style={styles.infoValue}>[{value.length} items]</Text>
                    </View>
                  );
                }
                return (
                  <View key={key} style={styles.infoRow}>
                    <Text style={styles.infoLabel}>{formatLabel(key)}</Text>
                    <Text style={styles.infoValue} numberOfLines={2}>
                      {typeof value === 'object' 
                        ? JSON.stringify(value) 
                        : String(value)}
                    </Text>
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
        <Text style={styles.title}>Vectors Collection</Text>
        <Text style={styles.subtitle}>{vectors.length} documents</Text>
      </View>

      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#ea2328" />
        </View>
      ) : vectors.length === 0 ? (
        <View style={styles.centerContainer}>
          <Text style={styles.emptyText}>No vectors found</Text>
          <Text style={styles.emptySubtext}>Pull data from server to populate</Text>
        </View>
      ) : (
        <FlatList
          data={vectors}
          renderItem={renderVectorItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
        />
      )}

      <TouchableOpacity style={styles.refreshButton} onPress={fetchVectors}>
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
              <Text style={styles.modalTitle}>Vector Details</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Text style={styles.closeButton}>✕</Text>
              </TouchableOpacity>
            </View>
            {renderDocumentDetail()}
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
  vectorItem: {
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
  vectorRow: {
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
  vectorInfo: {
    flex: 1,
  },
  vectorName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  vectorType: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  vectorPreview: {
    fontSize: 11,
    color: '#999',
    fontFamily: 'monospace',
    backgroundColor: '#f5f5f5',
    padding: 4,
    borderRadius: 4,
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
  detailImage: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    backgroundColor: '#f0f0f0',
  },
  infoContainer: {
    backgroundColor: '#f8f8f8',
    borderRadius: 8,
    padding: 12,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
  },
  infoLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  infoValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 1,
    textAlign: 'right',
  },
  embeddingContainer: {
    backgroundColor: '#f8f8f8',
    borderRadius: 8,
    padding: 12,
  },
  embeddingStats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 12,
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#ea2328',
  },
  statLabel: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  embeddingPreview: {
    fontSize: 11,
    color: '#666',
    fontFamily: 'monospace',
    backgroundColor: '#fff',
    padding: 8,
    borderRadius: 4,
  },
  docId: {
    fontSize: 12,
    color: '#999',
    fontFamily: 'monospace',
    backgroundColor: '#f0f0f0',
    padding: 8,
    borderRadius: 4,
  },
});
