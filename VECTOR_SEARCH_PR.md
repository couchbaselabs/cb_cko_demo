# Vector Search Support for cbl-reactnative

## PR Implementation Guide

**GitHub Issue:** https://github.com/Couchbase-Ecosystem/cbl-reactnative/issues/86

This document contains all the code changes needed to add vector search support (`APPROX_VECTOR_DISTANCE()` and `VectorIndexConfiguration`) to cbl-reactnative.

---

## Overview

The implementation requires changes to **3 repositories**:

| Repository | Language | Changes |
|------------|----------|---------|
| [cblite-js](https://github.com/Couchbase-Ecosystem/cblite-js) | TypeScript | Add `VectorIndex`, `VectorIndexConfiguration`, enums |
| [cbl-js-swift](https://github.com/Couchbase-Ecosystem/cbl-js-swift) | Swift | Add vector index creation in `CollectionManager` |
| [cbl-reactnative](https://github.com/Couchbase-Ecosystem/cbl-reactnative) | Bridge | Re-export new types, update Android Kotlin |

---

## Part 1: cblite-js Changes (TypeScript)

### File 1: `cblite/src/vector-index.ts` (NEW FILE)

```typescript
/**
 * vector-index.ts
 * 
 * Vector index support for Couchbase Lite vector search.
 * Enables APPROX_VECTOR_DISTANCE() queries for similarity search.
 * 
 * @see https://docs.couchbase.com/couchbase-lite/current/swift/working-with-vector-search.html
 */

import { IndexType, AbstractIndex } from './abstract-index';

/**
 * Distance metric used for vector similarity calculations.
 */
export enum DistanceMetric {
  /**
   * Euclidean distance (L2 norm).
   * Best for: Dense vectors where magnitude matters.
   */
  EUCLIDEAN = 'euclidean',
  
  /**
   * Squared Euclidean distance (faster, no sqrt).
   * Best for: When you only need relative ordering.
   */
  EUCLIDEAN_SQUARED = 'euclideanSquared',
  
  /**
   * Cosine similarity (normalized dot product).
   * Best for: Text embeddings, normalized vectors.
   */
  COSINE = 'cosine',
  
  /**
   * Dot product similarity.
   * Best for: When vectors are already normalized.
   */
  DOT = 'dot',
}

/**
 * Scalar Quantizer encoding types for vector compression.
 */
export enum ScalarQuantizerType {
  /** No quantization - full precision */
  NONE = 'none',
  /** 4-bit quantization */
  SQ4 = 'SQ4',
  /** 6-bit quantization */
  SQ6 = 'SQ6',
  /** 8-bit quantization (recommended) */
  SQ8 = 'SQ8',
}

/**
 * Vector encoding configuration for index compression.
 */
export class VectorEncoding {
  private _type: string;
  private _bits?: number;
  private _subquantizers?: number;

  private constructor(type: string, bits?: number, subquantizers?: number) {
    this._type = type;
    this._bits = bits;
    this._subquantizers = subquantizers;
  }

  /**
   * No encoding - vectors stored at full precision.
   */
  static none(): VectorEncoding {
    return new VectorEncoding('none');
  }

  /**
   * Scalar Quantizer encoding.
   * Reduces each dimension to fewer bits.
   * 
   * @param type - Quantization level (SQ4, SQ6, SQ8)
   */
  static scalarQuantizer(type: ScalarQuantizerType): VectorEncoding {
    return new VectorEncoding('SQ', undefined, undefined);
  }

  /**
   * Product Quantizer encoding.
   * Groups dimensions into subvectors and quantizes each.
   * 
   * @param subquantizers - Number of subquantizers (must divide dimensions evenly)
   * @param bits - Bits per subquantizer (4 or 8)
   */
  static productQuantizer(subquantizers: number, bits: number = 8): VectorEncoding {
    return new VectorEncoding('PQ', bits, subquantizers);
  }

  toJson(): any {
    if (this._type === 'none') {
      return { type: 'none' };
    } else if (this._type === 'SQ') {
      return { type: 'SQ' };
    } else {
      return {
        type: 'PQ',
        bits: this._bits,
        subquantizers: this._subquantizers,
      };
    }
  }
}

/**
 * Configuration for creating a vector index on a collection.
 * 
 * Vector indexes enable efficient approximate nearest neighbor (ANN) search
 * using the APPROX_VECTOR_DISTANCE() SQL++ function.
 * 
 * @example
 * ```typescript
 * // Create a vector index for 512-dimensional CLIP embeddings
 * const config = new VectorIndexConfiguration('embedding', 512, 100);
 * config.metric = DistanceMetric.COSINE;
 * await collection.createIndex('embedding_idx', config);
 * ```
 */
export class VectorIndexConfiguration {
  private _expression: string;
  private _dimensions: number;
  private _centroids: number;
  private _metric: DistanceMetric = DistanceMetric.EUCLIDEAN_SQUARED;
  private _encoding: VectorEncoding = VectorEncoding.none();
  private _minTrainingSize: number = 0;
  private _maxTrainingSize: number = 0;
  private _numProbes: number = 0;
  private _isLazy: boolean = false;

  /**
   * Creates a new VectorIndexConfiguration.
   * 
   * @param expression - The document property path containing the vector (e.g., "embedding")
   * @param dimensions - Number of dimensions in the vector (2-4096, must match your embedding model)
   * @param centroids - Number of centroids for clustering (typically sqrt(num_documents))
   */
  constructor(expression: string, dimensions: number, centroids: number) {
    if (dimensions < 2 || dimensions > 4096) {
      throw new Error('Vector dimensions must be between 2 and 4096');
    }
    if (centroids < 1) {
      throw new Error('Centroids must be at least 1');
    }
    this._expression = expression;
    this._dimensions = dimensions;
    this._centroids = centroids;
  }

  /** The expression identifying the vector field */
  get expression(): string {
    return this._expression;
  }

  /** Number of dimensions in the vector */
  get dimensions(): number {
    return this._dimensions;
  }

  /** Number of centroids for the index */
  get centroids(): number {
    return this._centroids;
  }

  /** Distance metric for similarity calculation */
  get metric(): DistanceMetric {
    return this._metric;
  }

  set metric(value: DistanceMetric) {
    this._metric = value;
  }

  /** Vector encoding for compression */
  get encoding(): VectorEncoding {
    return this._encoding;
  }

  set encoding(value: VectorEncoding) {
    this._encoding = value;
  }

  /** Minimum training size (0 = use default) */
  get minTrainingSize(): number {
    return this._minTrainingSize;
  }

  set minTrainingSize(value: number) {
    this._minTrainingSize = value;
  }

  /** Maximum training size (0 = use default) */
  get maxTrainingSize(): number {
    return this._maxTrainingSize;
  }

  set maxTrainingSize(value: number) {
    this._maxTrainingSize = value;
  }

  /** Number of probes during search (0 = use default) */
  get numProbes(): number {
    return this._numProbes;
  }

  set numProbes(value: number) {
    this._numProbes = value;
  }

  /** Whether the index should be built lazily */
  get isLazy(): boolean {
    return this._isLazy;
  }

  set isLazy(value: boolean) {
    this._isLazy = value;
  }

  /**
   * Serializes the configuration to JSON for native bridge.
   */
  toJson(): any {
    return {
      type: 'vector',
      expression: this._expression,
      dimensions: this._dimensions,
      centroids: this._centroids,
      metric: this._metric,
      encoding: this._encoding.toJson(),
      minTrainingSize: this._minTrainingSize,
      maxTrainingSize: this._maxTrainingSize,
      numProbes: this._numProbes,
      isLazy: this._isLazy,
    };
  }
}

/**
 * VectorIndex class for QueryBuilder-style index creation.
 * 
 * @example
 * ```typescript
 * const index = new VectorIndex('embedding', 512, 100);
 * index.setMetric(DistanceMetric.COSINE);
 * await collection.createIndex('my_vector_idx', index);
 * ```
 */
export class VectorIndex extends AbstractIndex {
  private _expression: string;
  private _dimensions: number;
  private _centroids: number;
  private _metric: DistanceMetric = DistanceMetric.EUCLIDEAN_SQUARED;
  private _encoding: VectorEncoding = VectorEncoding.none();
  private _minTrainingSize: number = 0;
  private _maxTrainingSize: number = 0;
  private _numProbes: number = 0;
  private _isLazy: boolean = false;

  constructor(expression: string, dimensions: number, centroids: number) {
    super();
    this._expression = expression;
    this._dimensions = dimensions;
    this._centroids = centroids;
  }

  setMetric(metric: DistanceMetric): VectorIndex {
    this._metric = metric;
    return this;
  }

  setEncoding(encoding: VectorEncoding): VectorIndex {
    this._encoding = encoding;
    return this;
  }

  setMinTrainingSize(size: number): VectorIndex {
    this._minTrainingSize = size;
    return this;
  }

  setMaxTrainingSize(size: number): VectorIndex {
    this._maxTrainingSize = size;
    return this;
  }

  setNumProbes(probes: number): VectorIndex {
    this._numProbes = probes;
    return this;
  }

  setLazy(lazy: boolean): VectorIndex {
    this._isLazy = lazy;
    return this;
  }

  type(): IndexType {
    // Add Vector = 3 to IndexType enum
    return 3 as IndexType;
  }

  language(): string {
    return '';
  }

  ignoreAccents(): boolean {
    return false;
  }

  items(): any[] {
    return [];
  }

  toJson(): any {
    return {
      type: 'vector',
      expression: this._expression,
      dimensions: this._dimensions,
      centroids: this._centroids,
      metric: this._metric,
      encoding: this._encoding.toJson(),
      minTrainingSize: this._minTrainingSize,
      maxTrainingSize: this._maxTrainingSize,
      numProbes: this._numProbes,
      isLazy: this._isLazy,
    };
  }
}
```

### File 2: `cblite/src/abstract-index.ts` (MODIFY)

Add `Vector` to the IndexType enum:

```typescript
export enum IndexType {
  Value = 0,
  FullText = 1,
  Geo = 2,
  Vector = 3,  // ADD THIS
}
```

### File 3: `cblite/src/index-builder.ts` (MODIFY)

Add vector index builder method:

```typescript
import { VectorIndex, DistanceMetric } from './vector-index';

// Add to IndexBuilder class:

/**
 * Creates a vector index for approximate nearest neighbor search.
 * 
 * @param expression - Property path containing the vector
 * @param dimensions - Number of vector dimensions
 * @param centroids - Number of centroids for clustering
 * @returns VectorIndex configured for the specified parameters
 * 
 * @example
 * ```typescript
 * const index = IndexBuilder.vectorIndex('embedding', 512, 100);
 * index.setMetric(DistanceMetric.COSINE);
 * await collection.createIndex('embedding_idx', index);
 * ```
 */
public static vectorIndex(
  expression: string,
  dimensions: number,
  centroids: number
): VectorIndex {
  return new VectorIndex(expression, dimensions, centroids);
}
```

### File 4: `cblite/src/index.ts` (MODIFY)

Add exports:

```typescript
// Add these exports
export {
  VectorIndex,
  VectorIndexConfiguration,
  VectorEncoding,
  DistanceMetric,
  ScalarQuantizerType,
} from './vector-index';
```

---

## Part 2: cbl-js-swift Changes (Swift)

### File 1: `CollectionManager.swift` (MODIFY)

Add vector index case to the `createIndex` method:

```swift
// MARK: Index Functions

public func createIndex(_ indexName: String,
                        indexType: String,
                        items: [[Any]],
                        indexConfig: [String: Any]? = nil,  // ADD THIS PARAMETER
                        collectionName: String,
                        scopeName: String,
                        databaseName: String) throws {
    guard let collection = try self.getCollection(
        collectionName,
        scopeName: scopeName,
        databaseName: databaseName) else {
        throw CollectionError.unableToFindCollection(collectionName: collectionName, scopeName: scopeName, databaseName: databaseName)
    }
    
    switch indexType {
    case "value":
        let index = IndexBuilder.valueIndex(items: IndexHelper.makeValueIndexItems(items))
        try collection.createIndex(index, name: indexName)
        
    case "full-text":
        let index = IndexBuilder.fullTextIndex(items: IndexHelper.makeFullTextIndexItems(items))
        try collection.createIndex(index, name: indexName)
        
    case "vector":
        // NEW: Handle vector index creation
        guard let config = indexConfig,
              let expression = config["expression"] as? String,
              let dimensions = config["dimensions"] as? UInt32,
              let centroids = config["centroids"] as? UInt32 else {
            throw CollectionError.cannotCreateIndex(indexName: indexName)
        }
        
        let vectorConfig = VectorIndexConfiguration(
            expression: expression,
            dimensions: dimensions,
            centroids: centroids
        )
        
        // Set metric
        if let metricStr = config["metric"] as? String {
            switch metricStr {
            case "cosine":
                vectorConfig.metric = .cosine
            case "euclidean":
                vectorConfig.metric = .euclidean
            case "euclideanSquared":
                vectorConfig.metric = .euclideanSquared
            case "dot":
                vectorConfig.metric = .dot
            default:
                vectorConfig.metric = .euclideanSquared
            }
        }
        
        // Set encoding
        if let encodingDict = config["encoding"] as? [String: Any],
           let encodingType = encodingDict["type"] as? String {
            switch encodingType {
            case "none":
                vectorConfig.encoding = .none
            case "SQ":
                vectorConfig.encoding = .scalarQuantizer(type: .SQ8)
            case "PQ":
                if let subquantizers = encodingDict["subquantizers"] as? UInt32,
                   let bits = encodingDict["bits"] as? UInt32 {
                    vectorConfig.encoding = .productQuantizer(subquantizers: subquantizers, bits: bits)
                }
            default:
                vectorConfig.encoding = .none
            }
        }
        
        // Set optional parameters
        if let minTraining = config["minTrainingSize"] as? UInt32, minTraining > 0 {
            vectorConfig.minTrainingSize = minTraining
        }
        if let maxTraining = config["maxTrainingSize"] as? UInt32, maxTraining > 0 {
            vectorConfig.maxTrainingSize = maxTraining
        }
        if let numProbes = config["numProbes"] as? UInt32, numProbes > 0 {
            vectorConfig.numProbes = numProbes
        }
        if let isLazy = config["isLazy"] as? Bool {
            vectorConfig.isLazy = isLazy
        }
        
        try collection.createIndex(withName: indexName, config: vectorConfig)
        
    default:
        throw CollectionError.unknownIndexType(indexType: indexType)
    }
}
```

### File 2: `IndexHelper.swift` (MODIFY)

Add helper for vector index items (if needed):

```swift
// Add to IndexHelper struct:

/// Extracts vector index configuration from JSON
public static func parseVectorConfig(_ config: [String: Any]) -> (
    expression: String,
    dimensions: UInt32,
    centroids: UInt32,
    metric: String?,
    encoding: [String: Any]?
)? {
    guard let expression = config["expression"] as? String,
          let dimensions = config["dimensions"] as? UInt32,
          let centroids = config["centroids"] as? UInt32 else {
        return nil
    }
    
    return (
        expression: expression,
        dimensions: dimensions,
        centroids: centroids,
        metric: config["metric"] as? String,
        encoding: config["encoding"] as? [String: Any]
    )
}
```

---

## Part 3: cbl-reactnative Changes

### File 1: `ios/CblReactnative.swift` (MODIFY)

Update the `collection_CreateIndex` method to pass the full config:

```swift
@objc(collection_CreateIndex:withIndexName:withIndex:fromCollectionWithName:fromDatabaseWithName:fromScopeWithName:withResolver:withRejecter:)
func collection_CreateIndex(
    indexName: NSString,
    index: NSDictionary,
    collectionName: NSString,
    name: NSString,
    scopeName: NSString,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
) -> Void {
    let (isError, args) = DataAdapter.shared.adaptCollectionArgs(name: name, collectionName: collectionName, scopeName: scopeName, reject: reject)
    let (isIndexError, indexArgs) = DataAdapter.shared.adaptIndex(index: index, reject: reject)
    if isError || isIndexError {
        return
    }
    
    backgroundQueue.async {
        do {
            // Extract full config for vector indexes
            var indexConfig: [String: Any]? = nil
            if indexArgs.indexType == "vector" {
                indexConfig = index as? [String: Any]
            }
            
            try CollectionManager.shared.createIndex(
                String(indexName),
                indexType: indexArgs.indexType,
                items: indexArgs.indexes,
                indexConfig: indexConfig,  // Pass full config for vector
                collectionName: args.collectionName,
                scopeName: args.scopeName,
                databaseName: args.databaseName
            )
            resolve(nil)
        } catch let error as NSError {
            reject("DATABASE_ERROR", error.localizedDescription, nil)
        } catch {
            reject("DATABASE_ERROR", error.localizedDescription, nil)
        }
    }
}
```

### File 2: `android/src/main/java/com/cblreactnative/CollectionManager.kt` (MODIFY)

Add Kotlin implementation for vector indexes:

```kotlin
// Add to CollectionManager.kt

import com.couchbase.lite.VectorIndexConfiguration
import com.couchbase.lite.VectorEncoding
import com.couchbase.lite.DistanceMetric

fun createIndex(
    indexName: String,
    indexType: String,
    items: List<List<Any>>,
    indexConfig: Map<String, Any>? = null,
    collectionName: String,
    scopeName: String,
    databaseName: String
) {
    val collection = getCollection(collectionName, scopeName, databaseName)
        ?: throw Exception("Collection not found: $collectionName")
    
    when (indexType) {
        "value" -> {
            val index = IndexBuilder.valueIndex(*IndexHelper.makeValueIndexItems(items).toTypedArray())
            collection.createIndex(indexName, index)
        }
        "full-text" -> {
            val index = IndexBuilder.fullTextIndex(*IndexHelper.makeFullTextIndexItems(items).toTypedArray())
            collection.createIndex(indexName, index)
        }
        "vector" -> {
            val config = indexConfig ?: throw Exception("Vector index requires config")
            val expression = config["expression"] as? String
                ?: throw Exception("Vector index requires expression")
            val dimensions = (config["dimensions"] as? Number)?.toLong()
                ?: throw Exception("Vector index requires dimensions")
            val centroids = (config["centroids"] as? Number)?.toLong()
                ?: throw Exception("Vector index requires centroids")
            
            val vectorConfig = VectorIndexConfiguration(expression, dimensions, centroids)
            
            // Set metric
            when (config["metric"] as? String) {
                "cosine" -> vectorConfig.metric = DistanceMetric.COSINE
                "euclidean" -> vectorConfig.metric = DistanceMetric.EUCLIDEAN
                "euclideanSquared" -> vectorConfig.metric = DistanceMetric.EUCLIDEAN_SQUARED
                "dot" -> vectorConfig.metric = DistanceMetric.DOT
            }
            
            // Set encoding
            val encodingConfig = config["encoding"] as? Map<String, Any>
            if (encodingConfig != null) {
                when (encodingConfig["type"] as? String) {
                    "none" -> vectorConfig.encoding = VectorEncoding.none()
                    "SQ" -> vectorConfig.encoding = VectorEncoding.scalarQuantizer()
                    "PQ" -> {
                        val subquantizers = (encodingConfig["subquantizers"] as? Number)?.toLong() ?: 0
                        val bits = (encodingConfig["bits"] as? Number)?.toLong() ?: 8
                        vectorConfig.encoding = VectorEncoding.productQuantizer(subquantizers, bits)
                    }
                }
            }
            
            // Optional parameters
            (config["minTrainingSize"] as? Number)?.toLong()?.let {
                if (it > 0) vectorConfig.minTrainingSize = it
            }
            (config["maxTrainingSize"] as? Number)?.toLong()?.let {
                if (it > 0) vectorConfig.maxTrainingSize = it
            }
            (config["numProbes"] as? Number)?.toLong()?.let {
                if (it > 0) vectorConfig.numProbes = it
            }
            (config["isLazy"] as? Boolean)?.let {
                vectorConfig.isLazy = it
            }
            
            collection.createIndex(indexName, vectorConfig)
        }
        else -> throw Exception("Unknown index type: $indexType")
    }
}
```

### File 3: `src/index.tsx` (MODIFY)

Export the new types:

```typescript
// Add to exports
export {
  VectorIndex,
  VectorIndexConfiguration,
  VectorEncoding,
  DistanceMetric,
  ScalarQuantizerType,
} from './cblite-js/cblite';
```

---

## Part 4: Usage Example

After the PR is merged, users can use vector search like this:

```typescript
import {
  VectorIndexConfiguration,
  DistanceMetric,
  VectorEncoding,
} from 'cbl-reactnative';

// 1. Create a vector index
const config = new VectorIndexConfiguration('embedding', 512, 100);
config.metric = DistanceMetric.COSINE;
config.encoding = VectorEncoding.scalarQuantizer(ScalarQuantizerType.SQ8);

await collection.createIndex('embedding_idx', config);

// 2. Query using APPROX_VECTOR_DISTANCE
const queryVector = [...]; // 512-dim float array
const query = `
  SELECT META().id, *, APPROX_VECTOR_DISTANCE(embedding, $queryVector) AS distance
  FROM catalog.vectors
  ORDER BY APPROX_VECTOR_DISTANCE(embedding, $queryVector)
  LIMIT 10
`;

const queryObj = await database.createQuery(query);
queryObj.parameters = new Parameters();
queryObj.parameters.setValue('queryVector', queryVector);

const results = await queryObj.execute();
```

---

## PR Checklist

- [ ] Fork cblite-js repository
- [ ] Create `vector-index.ts` with VectorIndex, VectorIndexConfiguration, enums
- [ ] Update `abstract-index.ts` to add Vector IndexType
- [ ] Update `index-builder.ts` to add vectorIndex() method
- [ ] Update exports in `index.ts`
- [ ] Fork cbl-js-swift repository  
- [ ] Update `CollectionManager.swift` to handle "vector" index type
- [ ] Fork cbl-reactnative repository
- [ ] Update iOS bridge to pass vector config
- [ ] Update Android Kotlin to handle vector indexes
- [ ] Update exports in `src/index.tsx`
- [ ] Add tests for vector index creation
- [ ] Add documentation/examples
- [ ] Submit PRs to all three repos

---

## Testing

To test the implementation:

1. Create a collection with vector data
2. Create a vector index
3. Run APPROX_VECTOR_DISTANCE query
4. Verify results return with distance values

```typescript
// Test script
async function testVectorSearch() {
  // Setup
  const db = new Database('test_db');
  await db.open();
  const collection = await db.createCollection('vectors', 'test');
  
  // Create test document with embedding
  const doc = new MutableDocument('test1');
  doc.setArray('embedding', new Array(512).fill(0).map(() => Math.random()));
  await collection.save(doc);
  
  // Create vector index
  const config = new VectorIndexConfiguration('embedding', 512, 10);
  config.metric = DistanceMetric.COSINE;
  await collection.createIndex('test_vector_idx', config);
  
  // Query
  const queryVector = new Array(512).fill(0).map(() => Math.random());
  const query = `
    SELECT META().id, APPROX_VECTOR_DISTANCE(embedding, $qv) AS distance
    FROM test.vectors
    LIMIT 5
  `;
  
  const params = new Parameters();
  params.setValue('qv', queryVector);
  
  const q = await db.createQuery(query);
  q.parameters = params;
  const results = await q.execute();
  
  console.log('Results:', results);
  // Should have distance values!
}
```

---

## References

- [Couchbase Lite Swift Vector Search](https://docs.couchbase.com/couchbase-lite/current/swift/working-with-vector-search.html)
- [Couchbase Lite Kotlin Vector Search](https://docs.couchbase.com/couchbase-lite/current/android/working-with-vector-search.html)
- [GitHub Issue #86](https://github.com/Couchbase-Ecosystem/cbl-reactnative/issues/86)
- [cbl-reactnative](https://github.com/Couchbase-Ecosystem/cbl-reactnative)
- [cblite-js](https://github.com/Couchbase-Ecosystem/cblite-js)
- [cbl-js-swift](https://github.com/Couchbase-Ecosystem/cbl-js-swift)
