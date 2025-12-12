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
  
  public readonly TEST_DOC_ID = 'img:00001';
  private readonly TEST_IMAGE_URL = 'https://www.protoolreviews.com/wp-content/uploads/2016/09/Wrench-Up-Close.jpg';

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

        this.replicator = await Replicator.create(config);

        this.changeListenerToken = await this.replicator.addChangeListener((change) => {
          const error = change.status.getError();
          const status = change.status.getActivityLevel();
          
          console.log('Replication status:', status);
          
          if (error !== undefined) {
            console.error('Replication error:', error);
            onStatusChange?.(`Error: ${error}`);
            reject(error);
            return;
          }

          onStatusChange?.(status);

          // For one-shot replication, STOPPED or IDLE means complete
          if (status === 'STOPPED' || status === 'IDLE' || status === 0 || status === 4) {
            console.log('One-time sync completed with status:', status);
            resolve();
          }
        });

        await this.replicator.start(false);
        console.log('One-time sync started');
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

  generateMockEmbedding(seed: string): number[] {
    const embedding = new Array(512).fill(0);
    for (let i = 0; i < 512; i++) {
      embedding[i] = Math.sin(seed.charCodeAt(i % seed.length) + i) * 0.5;
    }
    return embedding;
  }

  async searchSimilarVectors(queryVector: number[], limit: number = 10): Promise<any[]> {
    if (!this.vectorsCollection || !this.database) {
      return [];
    }

    try {
      // NOTE: cbl-reactnative v0.6.3 does NOT support APPROX_VECTOR_DISTANCE yet
      // Using simple query to return vectors for testing pipeline
      // Vector search requires vector index support which is still in beta
      const query = `
        SELECT META().id, *
        FROM catalog.vectors
        LIMIT ${limit}
      `;
      
      console.log('Vector query (no distance - not supported yet):', query);
      console.log('Query vector length:', queryVector.length);
      
      const queryObj = await this.database.createQuery(query);
      const results = await queryObj.execute();
      console.log('Vector query returned:', results.length, 'results');
      
      return results.map((row: any) => ({
        id: row.id,
        distance: null, // Vector distance not available in cbl-reactnative yet
        ...row.vectors
      }));
    } catch (error) {
      console.error('Error searching vectors:', error);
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

  async searchWithTestDoc(limit: number = 5): Promise<{ results: any[]; error?: string }> {
    const embedding = await this.getTestDocEmbedding();
    if (!embedding || embedding.length === 0) {
      return { results: [], error: 'No embedding found on test document. Generate one first.' };
    }

    console.log(`Searching with embedding: ${embedding.length} dimensions`);
    const results = await this.searchSimilarVectors(embedding, limit);
    return { results };
  }
}
