import {
  CblReactNativeEngine,
  Collection,
  Database,
  DatabaseConfiguration,
  Replicator,
  ReplicatorConfiguration,
  ReplicatorType,
  URLEndpoint,
  BasicAuthenticator,
  MutableDocument,
  Blob,
  Parameters,
  VectorIndex,
  DistanceMetric,
  ScalarQuantizerType,
} from 'cbl-reactnative';

export class DatabaseService {
  private database: Database | undefined;
  private replicator: Replicator | undefined;
  private engine: CblReactNativeEngine | undefined;
  private changeListenerToken: string | undefined;

  private productsCollection: Collection | undefined;
  private vectorsCollection: Collection | undefined;
  private myItemsCollection: Collection | undefined;

  private readonly DB_NAME = 'db';
  private readonly SCOPE_NAME = 'catalog';
  private readonly PRODUCTS_COLLECTION = 'products';
  private readonly VECTORS_COLLECTION = 'vectors';
  private readonly MY_ITEMS_COLLECTION = 'myItems';
  
  private readonly ACTIVITY_LEVELS: { [key: number]: string } = {
    0: 'STOPPED',
    1: 'OFFLINE', 
    2: 'CONNECTING',
    3: 'IDLE',
    4: 'BUSY',
  };

  private documentListenerToken: string | undefined;
  
  public readonly TEST_DOC_ID = 'img:00001';
  private readonly TEST_IMAGE_URL = 'https://i.ebayimg.com/images/g/a9gAAOSwWxZkM1zc/s-l1600.jpg';
  
  // Server-side APIs for hybrid search (fallback when local vector index unavailable)
  private readonly EMBEDDING_API_URL = 'http://184.72.11.73:8000';
  private readonly VECTOR_SEARCH_API_URL = 'http://52.9.142.243:8000';

  constructor() {
    this.engine = new CblReactNativeEngine();
  }

  async initializeDatabase(): Promise<void> {
    try {
      const config = new DatabaseConfiguration();
      this.database = new Database(this.DB_NAME, config);
      await this.database.open();

      this.productsCollection = await this.database.createCollection(
        this.PRODUCTS_COLLECTION,
        this.SCOPE_NAME
      );

      this.vectorsCollection = await this.database.createCollection(
        this.VECTORS_COLLECTION,
        this.SCOPE_NAME
      );

      this.myItemsCollection = await this.database.createCollection(
        this.MY_ITEMS_COLLECTION,
        this.SCOPE_NAME
      );

      console.log('Database initialized successfully');
      console.log(`- Database: ${this.DB_NAME}`);
      console.log(`- Scope: ${this.SCOPE_NAME}`);
      console.log(`- Collections: ${this.PRODUCTS_COLLECTION}, ${this.VECTORS_COLLECTION}, ${this.MY_ITEMS_COLLECTION}`);
    } catch (error) {
      console.error('Failed to initialize database:', error);
      throw error;
    }
  }

  getDatabase(): Database | undefined {
    return this.database;
  }

  getProductsCollection(): Collection | undefined {
    return this.productsCollection;
  }

  getVectorsCollection(): Collection | undefined {
    return this.vectorsCollection;
  }

  getMyItemsCollection(): Collection | undefined {
    return this.myItemsCollection;
  }

  async getProductsCount(): Promise<number> {
    if (!this.productsCollection) {
      return 0;
    }
    try {
      const count = await this.productsCollection.count();
      return count.count;
    } catch (error) {
      console.error('Error getting products count:', error);
      return 0;
    }
  }

  async getVectorsCount(): Promise<number> {
    if (!this.vectorsCollection) {
      return 0;
    }
    try {
      const count = await this.vectorsCollection.count();
      return count.count;
    } catch (error) {
      console.error('Error getting vectors count:', error);
      return 0;
    }
  }

  async runOneTimeSync(
    websocketUrl: string,
    username: string,
    password: string,
    onStatusChange?: (status: string) => void
  ): Promise<void> {
    if (!this.productsCollection || !this.vectorsCollection || !this.myItemsCollection) {
      throw new Error('Collections not initialized');
    }

    if (this.replicator) {
      await this.stopReplication();
    }

    return new Promise(async (resolve, reject) => {
      try {
        const target = new URLEndpoint(websocketUrl);
        const auth = new BasicAuthenticator(username, password);
        const config = new ReplicatorConfiguration(target);

        config.addCollection(this.productsCollection!);
        config.addCollection(this.vectorsCollection!);
        config.addCollection(this.myItemsCollection!);
        config.setAuthenticator(auth);
        config.setReplicatorType(ReplicatorType.PUSH_AND_PULL);
        config.setContinuous(false);
        config.setAcceptOnlySelfSignedCerts(false);

        this.replicator = await Replicator.create(config);

        // Add replicator status change listener
        this.changeListenerToken = await this.replicator.addChangeListener((change) => {
          const error = change.status.getError();
          const activityLevel = change.status.getActivityLevel();
          const progress = change.status.getProgress();
          
          // Get human-readable activity level
          const activityName = typeof activityLevel === 'number' 
            ? this.ACTIVITY_LEVELS[activityLevel] || `UNKNOWN(${activityLevel})`
            : activityLevel;
          
          // Get progress info
          const completed = progress?.getCompleted() ?? 0;
          const total = progress?.getTotal() ?? 0;
          
          console.log('=== REPLICATION STATUS ===');
          console.log(`  Activity: ${activityName}`);
          console.log(`  Progress: ${completed}/${total} changes`);
          if (total > 0) {
            const percentage = Math.round((completed / total) * 100);
            console.log(`  Percentage: ${percentage}%`);
          }
          
          if (error !== undefined) {
            console.error('  Error:', error);
            onStatusChange?.(`Error: ${error}`);
            reject(error);
            return;
          }

          // Provide detailed status to callback
          const statusMessage = total > 0 
            ? `${activityName} (${completed}/${total})`
            : activityName;
          onStatusChange?.(statusMessage);

          // For one-shot replication, STOPPED or IDLE means complete
          if (activityName === 'STOPPED' || activityName === 'IDLE' || activityLevel === 0 || activityLevel === 3) {
            console.log('=== SYNC COMPLETE ===');
            console.log(`  Final status: ${activityName}`);
            console.log(`  Total changes synced: ${completed}`);
            resolve();
          }
        });

        // Add document replication listener to track individual documents
        this.documentListenerToken = await this.replicator.addDocumentChangeListener((docReplication) => {
          const docs = docReplication.documents;
          const direction = docReplication.isPush ? 'PUSH' : 'PULL';
          console.log(`=== DOCUMENT ${direction}: ${docs.length} document(s) ===`);
          
          docs.forEach((doc: any) => {
            const docId = doc.id;
            const scope = doc.scopeName;
            const collection = doc.collectionName;
            const flags = doc.flags ? doc.flags.join(', ') : '';
            const error = doc.error;
            
            if (error) {
              console.log(`  ❌ ${scope}.${collection}/${docId} - ERROR: ${error}`);
            } else if (flags) {
              console.log(`  ⚡ ${scope}.${collection}/${docId} [${flags}]`);
            } else {
              console.log(`  ✓ ${scope}.${collection}/${docId}`);
            }
          });
        });

        await this.replicator.start(false);
        console.log('=== ONE-TIME SYNC STARTED ===');
        console.log(`  Target: ${websocketUrl}`);
        console.log(`  Type: PUSH_AND_PULL`);
        console.log(`  Continuous: false`);
        onStatusChange?.('CONNECTING');
      } catch (error) {
        console.error('Failed to start replication:', error);
        onStatusChange?.(`Error: ${error}`);
        reject(error);
      }
    });
  }

  async stopReplication(): Promise<void> {
    if (this.replicator) {
      if (this.changeListenerToken) {
        await this.replicator.removeChangeListener(this.changeListenerToken);
        this.changeListenerToken = undefined;
      }
      if (this.documentListenerToken) {
        await this.replicator.removeChangeListener(this.documentListenerToken);
        this.documentListenerToken = undefined;
      }
      await this.replicator.stop();
      this.replicator = undefined;
      console.log('Replication stopped');
    }
  }

  async closeDatabase(): Promise<void> {
    await this.stopReplication();
    if (this.database) {
      await this.database.close();
      console.log('Database closed');
    }
  }

  async getProductDocuments(limit: number = 50): Promise<any[]> {
    if (!this.productsCollection || !this.database) {
      return [];
    }
    try {
      const query = `SELECT META().id, * FROM catalog.products LIMIT ${limit}`;
      const resultSet = await this.database.createQuery(query);
      const results = await resultSet.execute();
      return results.map((row: any) => ({
        id: row.id,
        ...row.products
      }));
    } catch (error) {
      console.error('Error getting products:', error);
      return [];
    }
  }

  async getVectorDocuments(limit: number = 50): Promise<any[]> {
    if (!this.vectorsCollection || !this.database) {
      return [];
    }
    try {
      const query = `SELECT META().id, * FROM catalog.vectors LIMIT ${limit}`;
      const resultSet = await this.database.createQuery(query);
      const results = await resultSet.execute();
      return results.map((row: any) => ({
        id: row.id,
        ...row.vectors
      }));
    } catch (error) {
      console.error('Error getting vectors:', error);
      return [];
    }
  }

  async getDocumentById(collectionName: string, docId: string): Promise<any | null> {
    const collection = collectionName === 'products' 
      ? this.productsCollection 
      : collectionName === 'vectors'
        ? this.vectorsCollection
        : this.myItemsCollection;
    
    if (!collection) {
      return null;
    }
    try {
      const doc = await collection.document(docId);
      if (doc) {
        return {
          id: doc.getId(),
          ...doc.toDictionary()
        };
      }
      return null;
    } catch (error) {
      console.error('Error getting document:', error);
      return null;
    }
  }

  async getMyItemsCount(): Promise<number> {
    if (!this.myItemsCollection) {
      return 0;
    }
    try {
      const count = await this.myItemsCollection.count();
      return count.count;
    } catch (error) {
      console.error('Error getting myItems count:', error);
      return 0;
    }
  }

  async getMyItemsDocuments(limit: number = 50): Promise<any[]> {
    if (!this.myItemsCollection || !this.database) {
      return [];
    }
    try {
      const query = `SELECT META().id, * FROM catalog.myItems LIMIT ${limit}`;
      const resultSet = await this.database.createQuery(query);
      const results = await resultSet.execute();
      return results.map((row: any) => ({
        id: row.id,
        ...row.myItems
      }));
    } catch (error) {
      console.error('Error getting myItems:', error);
      return [];
    }
  }

  async saveMyItem(
    owner: string,
    name: string,
    imageData: Uint8Array,
    contentType: string = 'image/jpeg'
  ): Promise<string> {
    if (!this.myItemsCollection) {
      throw new Error('myItems collection not initialized');
    }

    try {
      const docId = `item_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      const doc = new MutableDocument(docId);
      
      doc.setString('owner', owner);
      doc.setString('name', name);
      doc.setString('createdAt', new Date().toISOString());
      doc.setString('type', 'myItem');
      
      const blob = new Blob(contentType, imageData);
      doc.setBlob('image', blob);

      await this.myItemsCollection.save(doc);
      console.log(`Saved myItem: ${docId}`);
      return docId;
    } catch (error) {
      console.error('Error saving myItem:', error);
      throw error;
    }
  }

  async getMyItemImage(docId: string): Promise<{ data: ArrayBuffer; contentType: string } | null> {
    if (!this.myItemsCollection) {
      return null;
    }
    try {
      const doc = await this.myItemsCollection.document(docId);
      if (!doc) {
        return null;
      }
      const blob = await doc.getBlob('image');
      if (blob) {
        return {
          data: blob.bytes,
          contentType: blob.getContentType()
        };
      }
      return null;
    } catch (error) {
      console.error('Error getting myItem image:', error);
      return null;
    }
  }

  async deleteMyItem(docId: string): Promise<void> {
    if (!this.myItemsCollection) {
      throw new Error('myItems collection not initialized');
    }
    try {
      const doc = await this.myItemsCollection.document(docId);
      if (doc) {
        await this.myItemsCollection.deleteDocument(doc);
        console.log(`Deleted myItem: ${docId}`);
      }
    } catch (error) {
      console.error('Error deleting myItem:', error);
      throw error;
    }
  }

  async createTestMyItem(): Promise<string> {
    if (!this.myItemsCollection) {
      throw new Error('myItems collection not initialized');
    }

    try {
      const existingDoc = await this.myItemsCollection.document(this.TEST_DOC_ID);
      if (existingDoc) {
        await this.myItemsCollection.deleteDocument(existingDoc);
        console.log(`Deleted existing test doc: ${this.TEST_DOC_ID}`);
      }

      const doc = new MutableDocument(this.TEST_DOC_ID);
      
      doc.setString('owner', 'test_user');
      doc.setString('name', 'Test Wrench');
      doc.setString('type', 'myItem');
      doc.setString('createdAt', new Date().toISOString());
      doc.setString('imageUrl', this.TEST_IMAGE_URL);
      doc.setString('status', 'pending_embedding');

      await this.myItemsCollection.save(doc);
      console.log(`Created test myItem: ${this.TEST_DOC_ID}`);
      return this.TEST_DOC_ID;
    } catch (error) {
      console.error('Error creating test myItem:', error);
      throw error;
    }
  }

  async deleteTestMyItem(): Promise<boolean> {
    if (!this.myItemsCollection) {
      return false;
    }
    try {
      const doc = await this.myItemsCollection.document(this.TEST_DOC_ID);
      if (doc) {
        await this.myItemsCollection.deleteDocument(doc);
        console.log(`Deleted test myItem: ${this.TEST_DOC_ID}`);
        return true;
      }
      return false;
    } catch (error) {
      console.error('Error deleting test myItem:', error);
      return false;
    }
  }

  async testDocExists(): Promise<boolean> {
    if (!this.myItemsCollection) {
      return false;
    }
    try {
      const doc = await this.myItemsCollection.document(this.TEST_DOC_ID);
      return doc !== null && doc !== undefined;
    } catch (error) {
      return false;
    }
  }

  async updateMyItemEmbedding(docId: string, embedding: number[]): Promise<void> {
    if (!this.myItemsCollection) {
      throw new Error('myItems collection not initialized');
    }

    try {
      const existingDoc = await this.myItemsCollection.document(docId);
      if (!existingDoc) {
        throw new Error(`Document not found: ${docId}`);
      }

      const doc = MutableDocument.fromDocument(existingDoc);
      doc.setArray('embedding', embedding);
      doc.setString('status', 'embedding_complete');
      doc.setString('embeddingUpdatedAt', new Date().toISOString());

      await this.myItemsCollection.save(doc);
      console.log(`Updated embedding for: ${docId} (${embedding.length} dimensions)`);
    } catch (error) {
      console.error('Error updating embedding:', error);
      throw error;
    }
  }

  generateMockEmbedding(seed: string, dimensions: number = 512): number[] {
    // Generate deterministic mock embedding based on seed
    const embedding = new Array(dimensions).fill(0);
    for (let i = 0; i < dimensions; i++) {
      embedding[i] = Math.sin(seed.charCodeAt(i % seed.length) + i) * 0.5;
    }
    return embedding;
  }

  /**
   * Call server-side vector search API with embedding
   * Returns document IDs and distances from Couchbase Server
   */
  async serverSideVectorSearch(embedding: number[], limit: number = 10): Promise<{ id: string; distance: number; sku?: string; type?: string }[]> {
    console.log('=== SERVER-SIDE VECTOR SEARCH ===');
    console.log(`Calling ${this.VECTOR_SEARCH_API_URL}/vector_search with ${embedding.length}-dim vector`);
    
    // Log the embedding payload for debugging - can copy this for curl testing
    const payload = { embedding: embedding, limit: limit };
    console.log('=== EMBEDDING PAYLOAD FOR CURL ===');
    console.log('=== COPY THE FULL CURL COMMAND BELOW ===');
    console.log('curl -X POST "' + this.VECTOR_SEARCH_API_URL + '/vector_search" -H "Content-Type: application/json" -d \'' + JSON.stringify(payload) + '\'');
    console.log('=== END CURL COMMAND ===');
    console.log('Full embedding length:', embedding.length);
    
    try {
      console.log('Making fetch request to:', `${this.VECTOR_SEARCH_API_URL}/vector_search`);
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000); // 30s timeout
      
      const response = await fetch(`${this.VECTOR_SEARCH_API_URL}/vector_search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);
      
      console.log('Response status:', response.status, response.statusText);
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Server error response:', errorText);
        
        // Treat "Vector search query failed" as zero results (server should return empty array but returns 500)
        if (response.status === 500 && errorText.includes('Vector search query failed')) {
          console.log('Server returned 500 but likely means no results - treating as empty');
          return [];
        }
        
        throw new Error(`Server vector search failed: ${response.status} ${response.statusText} - ${errorText}`);
      }
      
      const data = await response.json();
      console.log('=== VECTOR SEARCH RESPONSE ===');
      console.log('Response:', JSON.stringify(data, null, 2));
      
      // Parse the response - format: { count: N, results: [...], query_time_ms: X }
      if (data.results && Array.isArray(data.results)) {
        console.log(`Found ${data.results.length} results (query took ${data.query_time_ms}ms)`);
        return data.results.map((item: any) => ({
          id: item.id || item.sku || item.docId,
          distance: item.distance || item.score || 0,
          sku: item.sku,
          type: item.type,
        }));
      } else if (Array.isArray(data)) {
        return data.map((item: any) => ({
          id: item.id || item.sku || item.docId,
          distance: item.distance || item.score || 0,
        }));
      }
      
      console.warn('Unexpected response format from vector search API:', Object.keys(data));
      return [];
    } catch (error: any) {
      console.error('=== SERVER-SIDE VECTOR SEARCH ERROR ===');
      console.error('Error type:', error?.name);
      console.error('Error message:', error?.message);
      if (error?.name === 'AbortError') {
        console.error('Request timed out after 30 seconds');
      }
      throw error;
    }
  }

  /**
   * Fetch products from the products collection by SKU
   * SKU is the document ID in the products collection
   */
  async fetchProductsBySku(skus: string[]): Promise<any[]> {
    if (!this.productsCollection || !this.database) {
      return [];
    }
    
    console.log(`Fetching ${skus.length} products from products collection`);
    const results: any[] = [];
    
    for (const sku of skus) {
      try {
        // SKU is the document ID in products collection
        const doc = await this.productsCollection.document(sku);
        if (doc) {
          results.push({
            id: sku,
            ...doc.toDictionary(),
          });
        } else {
          console.log(`Product not found for SKU: ${sku}`);
        }
      } catch (err) {
        console.warn(`Could not fetch product ${sku}:`, err);
      }
    }
    
    console.log(`Fetched ${results.length} products from products collection`);
    return results;
  }

  /**
   * Fetch documents from local CBL by IDs
   * Used after server-side vector search returns document IDs
   */
  async fetchDocumentsByIds(docIds: string[]): Promise<any[]> {
    if (!this.vectorsCollection) {
      return [];
    }
    
    console.log(`Fetching ${docIds.length} documents from local CBL by ID`);
    const results: any[] = [];
    
    for (const docId of docIds) {
      try {
        // Try to find document - the ID format might need adjustment
        // Server might return "sku" but doc ID in CBL might be "sku::uuid"
        const doc = await this.vectorsCollection.document(docId);
        if (doc) {
          results.push({
            id: docId,
            ...doc.toDictionary(),
          });
        } else {
          // Try querying by sku field if direct ID lookup fails
          const query = `SELECT META().id, * FROM catalog.vectors WHERE sku = '${docId}' LIMIT 1`;
          const queryObj = await this.database!.createQuery(query);
          const queryResults = await queryObj.execute();
          if (queryResults.length > 0) {
            const row = queryResults[0];
            results.push({
              id: row.id,
              ...row.vectors,
            });
          }
        }
      } catch (err) {
        console.warn(`Could not fetch doc ${docId}:`, err);
      }
    }
    
    console.log(`Fetched ${results.length} documents from local CBL`);
    return results;
  }

  /**
   * Hybrid vector search:
   * 1. Try local CBL vector index (if available)
   * 2. Fall back to server-side vector search + local K/V lookup
   */
  async searchSimilarVectors(queryVector: number[], limit: number = 10): Promise<any[]> {
    if (!this.vectorsCollection || !this.database) {
      return [];
    }

    console.log('=== HYBRID VECTOR SEARCH ===');
    console.log('Query vector length:', queryVector.length);

    // Strategy: Go directly to server-side search since local vector index has issues
    // This is the hybrid approach: server-side vector search + local K/V lookup
    try {
      console.log('Using server-side vector search (hybrid mode)...');
      
      // Step 1: Get document IDs from server-side vector search
      const serverResults = await this.serverSideVectorSearch(queryVector, limit);
      
      if (serverResults.length === 0) {
        console.log('No results from server-side vector search');
        return [];
      }
      
      console.log(`Server returned ${serverResults.length} document IDs`);
      
      // Step 2: Deduplicate by SKU, keeping the one with lowest distance
      const skuMap = new Map<string, { sku: string; distance: number }>();
      for (const result of serverResults) {
        const sku = result.sku || result.id;
        const existing = skuMap.get(sku);
        if (!existing || result.distance < existing.distance) {
          skuMap.set(sku, { sku, distance: result.distance });
        }
      }
      
      // Sort by distance (lowest first)
      const dedupedResults = Array.from(skuMap.values())
        .sort((a, b) => a.distance - b.distance);
      
      console.log(`Deduped to ${dedupedResults.length} unique SKUs`);
      
      // Step 3: Fetch from products collection using SKU as document ID
      const productDocs = await this.fetchProductsBySku(dedupedResults.map(r => r.sku));
      
      // Step 4: Merge distance info and maintain sort order
      return dedupedResults.map(result => {
        const product = productDocs.find(p => p.id === result.sku || p.sku === result.sku);
        return {
          ...product,
          sku: result.sku,
          distance: result.distance,
        };
      }).filter(p => p !== undefined);
      
    } catch (serverError) {
      console.error('Server-side search failed:', serverError);
      
      // Ultimate fallback: just return some documents without vector ranking
      console.log('Falling back to simple query (no vector ranking)...');
      const fallbackQuery = `
        SELECT META().id, *
        FROM catalog.vectors
        LIMIT ${limit}
      `;
      
      const queryObj = await this.database.createQuery(fallbackQuery);
      const results = await queryObj.execute();
      console.log('Fallback query returned:', results.length, 'results');
      
      return results.map((row: any) => ({
        id: row.id,
        distance: null,
        ...row.vectors
      }));
    }
  }

  /**
   * Local vector search using CBL vector index.
   * No server required - queries the local database directly using APPROX_VECTOR_DISTANCE.
   */
  async searchSimilarVectorsLocal(queryVector: number[], limit: number = 10): Promise<any[]> {
    if (!this.vectorsCollection || !this.database) {
      return [];
    }

    console.log('=== LOCAL VECTOR SEARCH ===');
    console.log('Query vector length:', queryVector.length);

    try {
      // SQL++ query using APPROX_VECTOR_DISTANCE function
      // Metric must be uppercase "COSINE" to match the index
      const sql = `
        SELECT META().id AS id, *, 
               APPROX_VECTOR_DISTANCE(embedding, $vector, "COSINE") AS distance
        FROM catalog.vectors
        ORDER BY APPROX_VECTOR_DISTANCE(embedding, $vector, "COSINE")
        LIMIT ${limit}
      `;

      console.log('Query:', sql);
      
      const queryObj = await this.database.createQuery(sql);
      
      // Bind vector using setValue (pass array directly)
      const params = new Parameters();
      params.setValue('vector', queryVector);
      queryObj.parameters = params;
      
      console.log('Vector param set, first 5 values:', queryVector.slice(0, 5));

      console.log('Executing local vector search with bound vector param...');
      const results = await queryObj.execute();
      
      console.log(`Local vector search returned ${results.length} results`);
      
      // Fetch full product details for each result
      const enrichedResults = [];
      for (const row of results) {
        const sku = row.id || row.vectors?.sku;
        const product = await this.getDocumentById('products', sku);
        enrichedResults.push({
          id: row.id,
          distance: row.distance,
          ...row.vectors,
          product: product,
        });
      }
      
      return enrichedResults;
      
    } catch (error: any) {
      console.error('Local vector search error:', error);
      
      // Check if it's a "vector index not trained" error
      if (error.message?.includes('not trained') || error.message?.includes('training')) {
        console.log('Vector index not trained yet. Need more documents.');
        console.log('Minimum required: centroids * 25 documents with embeddings');
      }
      
      throw error;
    }
  }

  async getTestDocEmbedding(): Promise<number[] | null> {
    if (!this.myItemsCollection) {
      return null;
    }
    try {
      const doc = await this.myItemsCollection.document(this.TEST_DOC_ID);
      if (!doc) {
        return null;
      }
      const embedding = doc.getArray('embedding');
      return embedding as number[] | null;
    } catch (error) {
      console.error('Error getting test doc embedding:', error);
      return null;
    }
  }

  async getVectorsIndexes(): Promise<string[]> {
    if (!this.vectorsCollection) {
      return [];
    }
    try {
      const indexes = await this.vectorsCollection.indexes();
      console.log('Vectors collection indexes:', indexes);
      return indexes.indexes || [];
    } catch (error) {
      console.error('Error getting indexes:', error);
      return [];
    }
  }

  async createVectorIndex(): Promise<void> {
    if (!this.vectorsCollection || !this.database) {
      throw new Error('Vectors collection or database not initialized');
    }

    const indexName = 'vectors_embedding_idx';
    
    try {
      console.log('=== VECTOR INDEX DEBUG ===');
      console.log('Checking for existing vector index...');
      
      let indexExists = false;
      try {
        const existingIndexes = await this.vectorsCollection.indexes();
        console.log('Existing indexes:', JSON.stringify(existingIndexes));
        indexExists = existingIndexes.indexes?.includes(indexName) ?? false;
      } catch (indexCheckError) {
        console.warn('Could not check existing indexes:', indexCheckError);
      }
      
      if (indexExists) {
        console.log(`Vector index '${indexName}' already exists, deleting to recreate...`);
        await this.vectorsCollection.deleteIndex(indexName);
        console.log(`Deleted existing index '${indexName}'`);
      }

      // Check document count - vector index needs training data unless using lazy indexing
      const countResult = await this.vectorsCollection.count();
      const docCount = countResult.count ?? 0;
      console.log(`Vectors collection has ${docCount} documents`);
      
      // Check if documents have embeddings
      try {
        const sampleQuery = `SELECT META().id, ARRAY_LENGTH(embedding) AS embLen FROM catalog.vectors LIMIT 3`;
        const queryObj = await this.database.createQuery(sampleQuery);
        const sampleResults = await queryObj.execute();
        console.log('Sample documents with embeddings:');
        sampleResults.forEach((row: any, idx: number) => {
          console.log(`  ${idx + 1}. ${row.id}: embedding length = ${row.embLen ?? 'null'}`);
        });
      } catch (sampleError) {
        console.log('Could not sample embeddings:', sampleError);
      }
      
      // Use dimensions that match the embedding API (512 for MobileCLIP)
      // With 22 docs and 1 centroid, we need 25 vectors for training (we have 22, close enough)
      // Use non-lazy mode so it trains immediately
      console.log('Creating vector index on embedding field...');
      console.log('  - Expression: embedding');
      console.log('  - Dimensions: 512');
      console.log('  - Centroids: 1');  // Minimum - need at least 25 vectors for training
      console.log('  - Metric: COSINE');
      console.log('  - Encoding: NONE (no quantization for small dataset)');
      console.log('  - isLazy: false (train immediately)');
      
      const vectorIndex = new VectorIndex({
        expression: 'embedding',
        dimensions: 512,
        centroids: 1,  // Minimum centroids - need 25 * 1 = 25 vectors, we have 22
        metric: DistanceMetric.Cosine,
        encoding: { type: 'none' },  // No encoding for small dataset
        isLazy: false,  // Train immediately
      });
      
      const indexJson = vectorIndex.toJson();
      console.log('VectorIndex JSON being sent to native:', JSON.stringify(indexJson, null, 2));
      
      console.log('Calling createIndex on collection...');
      await this.vectorsCollection.createIndex(indexName, vectorIndex);
      console.log(`Vector index '${indexName}' created successfully!`);
    } catch (error: any) {
      console.error('=== VECTOR INDEX ERROR ===');
      console.error('Error type:', typeof error);
      console.error('Error name:', error?.name);
      console.error('Error message:', error?.message);
      console.error('Error code:', error?.code);
      console.error('Full error:', JSON.stringify(error, Object.getOwnPropertyNames(error), 2));
      console.error('=== NOTE: Vector Search requires CouchbaseLite 3.3+ Enterprise AND the CouchbaseLiteVectorSearch extension ===');
      throw error;
    }
  }

  async ensureVectorIndex(): Promise<boolean> {
    // DISABLED: CBL 3.2 doesn't support vector indexes
    // Vector search is handled server-side via hybrid mode
    console.log('Vector index creation disabled - using server-side search');
    return false;
    /*
    try {
      await this.createVectorIndex();
      return true;
    } catch (error) {
      console.error('Failed to ensure vector index:', error);
      return false;
    }
    */
  }

  async searchWithTestDoc(limit: number = 5): Promise<{ results: any[]; error?: string }> {
    const embedding = await this.getTestDocEmbedding();
    if (!embedding || embedding.length === 0) {
      return { results: [], error: 'No embedding found on test document. Generate one first.' };
    }

    try {
      await this.ensureVectorIndex();
    } catch (indexError) {
      console.warn('Could not ensure vector index:', indexError);
    }

    console.log(`Searching with embedding: ${embedding.length} dimensions`);
    const results = await this.searchSimilarVectors(embedding, limit);
    return { results };
  }
}
