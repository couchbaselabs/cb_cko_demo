import React, { useState, useEffect } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TextInput, 
  TouchableOpacity, 
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
  FlatList,
  Switch,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDatabase } from '../providers/DatabaseProvider';
import { useSettings } from '../providers/SettingsProvider';

const STORAGE_KEYS = {
  SYNC_URL: '@sync_gateway_url',
  USERNAME: '@sync_username',
  PASSWORD: '@sync_password',
};

const DEFAULT_URL = 'wss://vexlc6f-ekguwo9l.apps.cloud.couchbase.com:4984/cko';
const DEFAULT_USERNAME = 'fujio';
const DEFAULT_PASSWORD = 'Couchbase123!';

export default function SettingsScreen() {
  const { databaseService, isInitialized } = useDatabase();
  const { useBackupAPI, setUseBackupAPI } = useSettings();
  const [syncUrl, setSyncUrl] = useState<string>(DEFAULT_URL);
  const [username, setUsername] = useState<string>(DEFAULT_USERNAME);
  const [password, setPassword] = useState<string>(DEFAULT_PASSWORD);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<string>('Ready');
  const [productsCount, setProductsCount] = useState<number>(0);
  const [vectorsCount, setVectorsCount] = useState<number>(0);
  const [myItemsCount, setMyItemsCount] = useState<number>(0);
  const [testDocExists, setTestDocExists] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [showResultsModal, setShowResultsModal] = useState<boolean>(false);

  useEffect(() => {
    loadSettings();
    if (isInitialized) {
      fetchCounts();
    }
  }, [isInitialized]);

  const loadSettings = async () => {
    try {
      const savedUrl = await AsyncStorage.getItem(STORAGE_KEYS.SYNC_URL);
      const savedUsername = await AsyncStorage.getItem(STORAGE_KEYS.USERNAME);
      const savedPassword = await AsyncStorage.getItem(STORAGE_KEYS.PASSWORD);
      
      if (savedUrl) setSyncUrl(savedUrl);
      if (savedUsername) setUsername(savedUsername);
      if (savedPassword) setPassword(savedPassword);
    } catch (error) {
      console.error('Error loading settings:', error);
    }
  };

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.SYNC_URL, syncUrl);
      await AsyncStorage.setItem(STORAGE_KEYS.USERNAME, username);
      await AsyncStorage.setItem(STORAGE_KEYS.PASSWORD, password);
      Alert.alert('Success', 'Settings saved successfully');
    } catch (error) {
      console.error('Error saving settings:', error);
      Alert.alert('Error', 'Failed to save settings');
    } finally {
      setIsSaving(false);
    }
  };

  const fetchCounts = async () => {
    try {
      const products = await databaseService.getProductsCount();
      const vectors = await databaseService.getVectorsCount();
      const myItems = await databaseService.getMyItemsCount();
      const hasTestDoc = await databaseService.testDocExists();
      setProductsCount(products);
      setVectorsCount(vectors);
      setMyItemsCount(myItems);
      setTestDocExists(hasTestDoc);
    } catch (error) {
      console.error('Error fetching counts:', error);
    }
  };

  const handleSync = async () => {
    if (isSyncing) return;

    setIsSyncing(true);
    setSyncStatus('Starting...');

    try {
      await databaseService.runOneTimeSync(
        syncUrl,
        username,
        password,
        (status) => setSyncStatus(String(status))
      );
      setSyncStatus('Completed');
      await fetchCounts();
    } catch (error) {
      console.error('Sync error:', error);
      setSyncStatus(`Error: ${error}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCreateTestDoc = async () => {
    try {
      await databaseService.createTestMyItem();
      Alert.alert('Success', `Created test document: ${databaseService.TEST_DOC_ID}`);
      await fetchCounts();
    } catch (error) {
      Alert.alert('Error', `Failed to create test document: ${error}`);
    }
  };

  const handleDeleteTestDoc = async () => {
    try {
      const deleted = await databaseService.deleteTestMyItem();
      if (deleted) {
        Alert.alert('Success', `Deleted test document: ${databaseService.TEST_DOC_ID}`);
      } else {
        Alert.alert('Info', 'Test document does not exist');
      }
      await fetchCounts();
    } catch (error) {
      Alert.alert('Error', `Failed to delete test document: ${error}`);
    }
  };

  const handleGenerateMockEmbedding = async () => {
    try {
      const exists = await databaseService.testDocExists();
      if (!exists) {
        Alert.alert('Error', 'Test document does not exist. Create it first.');
        return;
      }

      const mockEmbedding = databaseService.generateMockEmbedding('test_wrench_image');
      await databaseService.updateMyItemEmbedding(databaseService.TEST_DOC_ID, mockEmbedding);
      
      Alert.alert(
        'Success', 
        `Generated mock embedding:\n• Dimensions: ${mockEmbedding.length}\n• Status: embedding_complete`
      );
      await fetchCounts();
    } catch (error) {
      Alert.alert('Error', `Failed to generate embedding: ${error}`);
    }
  };

  const handleTestVectorSearch = async () => {
    setIsSearching(true);
    try {
      const { results, error } = await databaseService.searchWithTestDoc(5);
      
      if (error) {
        Alert.alert('Error', error);
        return;
      }

      setSearchResults(results);
      setShowResultsModal(true);
      console.log('Vector search results:', results);
    } catch (error) {
      Alert.alert('Error', `Vector search failed: ${error}`);
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sync Gateway Configuration</Text>
        
        <Text style={styles.label}>WebSocket URL</Text>
        <TextInput
          style={styles.input}
          value={syncUrl}
          onChangeText={setSyncUrl}
          placeholder="wss://..."
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.label}>Username</Text>
        <TextInput
          style={styles.input}
          value={username}
          onChangeText={setUsername}
          placeholder="Username"
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />

        <TouchableOpacity 
          style={styles.saveButton} 
          onPress={saveSettings}
          disabled={isSaving}
        >
          <Text style={styles.buttonText}>
            {isSaving ? 'Saving...' : 'Save Settings'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Database Info</Text>
        
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Database Name</Text>
          <Text style={styles.infoValue}>db</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Scope</Text>
          <Text style={styles.infoValue}>catalog</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Products Count</Text>
          <Text style={styles.infoValue}>{productsCount}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Vectors Count</Text>
          <Text style={styles.infoValue}>{vectorsCount}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>My Items Count</Text>
          <Text style={styles.infoValue}>{myItemsCount}</Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Embedding Mode</Text>
        
        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>{useBackupAPI ? '🌐 Online' : '📱 Offline'}</Text>
            <Text style={styles.toggleDescription}>
              {useBackupAPI 
                ? 'REST API for embeddings' 
                : 'Local embeddings'}
            </Text>
          </View>
          <Switch
            value={useBackupAPI}
            onValueChange={setUseBackupAPI}
            trackColor={{ false: '#ccc', true: '#28a745' }}
            thumbColor={useBackupAPI ? '#fff' : '#f4f3f4'}
          />
        </View>
        
        <Text style={styles.apiNote}>
          Online: Send images to REST endpoint for real embeddings.{'\n'}
          Offline: Generate embeddings locally and query Couchbase Lite vector index.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sync Controls</Text>
        
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, isSyncing && styles.statusDotActive]} />
          <Text style={styles.statusText}>{syncStatus}</Text>
        </View>

        <TouchableOpacity 
          style={[styles.syncButton, isSyncing && styles.syncButtonDisabled]} 
          onPress={handleSync}
          disabled={isSyncing}
        >
          <Text style={styles.buttonText}>
            {isSyncing ? 'Syncing...' : 'Pull Data from Server'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Dev Tools</Text>
        
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Test Doc (img:00001)</Text>
          <Text style={[styles.infoValue, testDocExists ? styles.textSuccess : styles.textMuted]}>
            {testDocExists ? 'Exists' : 'Not created'}
          </Text>
        </View>

        <View style={styles.buttonRow}>
          <TouchableOpacity 
            style={[styles.smallButton, styles.createButton]} 
            onPress={handleCreateTestDoc}
          >
            <Text style={styles.smallButtonText}>Create Test Doc</Text>
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.smallButton, styles.deleteButton]} 
            onPress={handleDeleteTestDoc}
          >
            <Text style={styles.smallButtonText}>Delete Test Doc</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity 
          style={[styles.embeddingButton, !testDocExists && styles.buttonDisabled]} 
          onPress={handleGenerateMockEmbedding}
          disabled={!testDocExists}
        >
          <Text style={styles.buttonText}>Generate Mock Embedding (512-dim)</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={[styles.searchButton, (!testDocExists || isSearching) && styles.buttonDisabled]} 
          onPress={handleTestVectorSearch}
          disabled={!testDocExists || isSearching}
        >
          {isSearching ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.buttonText}>🔍 Test Vector Search</Text>
          )}
        </TouchableOpacity>

        <Text style={styles.devNote}>
          Creates a wrench image doc for testing visual search.{'\n'}
          Mock embedding simulates CLIP output for pipeline testing.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Software Versions</Text>
        
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>React Native</Text>
          <Text style={styles.infoValue}>0.76.3</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Expo SDK</Text>
          <Text style={styles.infoValue}>52.0.0</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Expo Router</Text>
          <Text style={styles.infoValue}>4.0.0</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>cbl-reactnative</Text>
          <Text style={styles.infoValue}>0.6.3</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Couchbase Lite</Text>
          <Text style={styles.infoValue}>3.2.x</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>React</Text>
          <Text style={styles.infoValue}>18.3.1</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>TypeScript</Text>
          <Text style={styles.infoValue}>5.3.3</Text>
        </View>
      </View>

      <Modal
        animationType="slide"
        transparent={true}
        visible={showResultsModal}
        onRequestClose={() => setShowResultsModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Vector Search Results</Text>
              <TouchableOpacity onPress={() => setShowResultsModal(false)}>
                <Text style={styles.closeButton}>✕</Text>
              </TouchableOpacity>
            </View>
            
            {searchResults.length === 0 ? (
              <View style={styles.noResults}>
                <Text style={styles.noResultsText}>No matching vectors found</Text>
                <Text style={styles.noResultsSubtext}>
                  The vectors collection may not have compatible embeddings
                </Text>
              </View>
            ) : (
              <FlatList
                data={searchResults}
                keyExtractor={(item, index) => item.id || `result-${index}`}
                renderItem={({ item, index }) => (
                  <View style={styles.resultItem}>
                    <View style={styles.resultRank}>
                      <Text style={styles.resultRankText}>#{index + 1}</Text>
                    </View>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultId}>{item.id}</Text>
                      {item.product_id && (
                        <Text style={styles.resultMeta}>Product: {item.product_id}</Text>
                      )}
                      {item.distance != null && (
                        <Text style={styles.resultDistance}>
                          Distance: {item.distance.toFixed(4)}
                        </Text>
                      )}
                    </View>
                  </View>
                )}
                contentContainerStyle={styles.resultsList}
              />
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  section: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    color: '#666',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  saveButton: {
    backgroundColor: '#666',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  syncButton: {
    backgroundColor: '#ea2328',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  syncButtonDisabled: {
    backgroundColor: '#ccc',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  toggleInfo: {
    flex: 1,
    marginRight: 12,
  },
  toggleLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  toggleDescription: {
    fontSize: 13,
    color: '#666',
    marginTop: 2,
  },
  apiNote: {
    fontSize: 12,
    color: '#999',
    marginTop: 12,
    lineHeight: 18,
  },
  infoLabel: {
    fontSize: 14,
    color: '#666',
  },
  infoValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#999',
    marginRight: 10,
  },
  statusDotActive: {
    backgroundColor: '#28a745',
  },
  statusText: {
    fontSize: 14,
    color: '#333',
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 10,
  },
  smallButton: {
    flex: 1,
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
  },
  createButton: {
    backgroundColor: '#28a745',
  },
  deleteButton: {
    backgroundColor: '#dc3545',
  },
  smallButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  textSuccess: {
    color: '#28a745',
  },
  textMuted: {
    color: '#999',
  },
  devNote: {
    fontSize: 12,
    color: '#999',
    fontStyle: 'italic',
    marginTop: 12,
    textAlign: 'center',
  },
  embeddingButton: {
    backgroundColor: '#6f42c1',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  searchButton: {
    backgroundColor: '#0d6efd',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  buttonDisabled: {
    backgroundColor: '#ccc',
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
    maxHeight: '70%',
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
  noResults: {
    padding: 40,
    alignItems: 'center',
  },
  noResultsText: {
    fontSize: 16,
    color: '#666',
    marginBottom: 8,
  },
  noResultsSubtext: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
  resultsList: {
    padding: 16,
  },
  resultItem: {
    flexDirection: 'row',
    backgroundColor: '#f8f8f8',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  resultRank: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#ea2328',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  resultRankText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  resultInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  resultId: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    fontFamily: 'monospace',
  },
  resultMeta: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  resultDistance: {
    fontSize: 12,
    color: '#0d6efd',
    marginTop: 2,
    fontWeight: '500',
  },
});
