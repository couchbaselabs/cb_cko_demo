# Vector Query Implementation Guide

This guide adds **local vector similarity search** to `cbl-reactnative` so you can query Couchbase Lite using embeddings without a remote server.

## ⚠️ Important: Platform Requirements

**Couchbase Lite Vector Search requires:**
- **Physical iOS device** (recommended) OR
- **iOS Simulator on Intel Mac with AVX2** support
- **NOT supported**: iOS Simulator on Apple Silicon (M1/M2/M3)

The Vector Search extension uses AVX2 instructions on Intel or NEON on ARM. 
Apple Silicon Macs running x86 simulators cannot execute AVX2 instructions.

**If you see "N1QL syntax error near character 216"**, it means the `APPROX_VECTOR_DISTANCE()` 
function is not recognized because the VectorSearch extension failed to load.

## Overview

```
┌─────────────────────────────────────────────────────────────┐
│  Your App: Generate 512-dim embedding → Query CBL locally   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  SQL++: APPROX_VECTOR_DISTANCE(embedding, $queryVector)     │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  CBL Vector Index → Returns docs sorted by similarity       │
└─────────────────────────────────────────────────────────────┘
```

---

## Step 1: Update `cbl-js-swift` (Swift Layer)

### File: `QueryHelper.swift`

Find the `getParamatersFromJson()` function and add the `"vector"` case to the switch statement.

**Location:** Look for the switch statement that handles parameter types (string, float, boolean, etc.)

**Add this case:**

```swift
case "vector":
    // Handle vector embedding arrays for APPROX_VECTOR_DISTANCE queries
    if let vectorValue = value as? [Double] {
        parameters.setArray(vectorValue, forName: key)
    } else if let vectorValue = value as? [NSNumber] {
        // Convert NSNumber array to native types
        let doubleArray = vectorValue.map { $0.doubleValue }
        parameters.setArray(doubleArray, forName: key)
    } else if let vectorValue = value as? [Float] {
        // Convert Float array to Double for consistency
        let doubleArray = vectorValue.map { Double($0) }
        parameters.setArray(doubleArray, forName: key)
    } else if let vectorValue = value as? [Any] {
        // Generic array handling - convert to doubles
        let doubleArray = vectorValue.compactMap { element -> Double? in
            if let num = element as? NSNumber {
                return num.doubleValue
            } else if let num = element as? Double {
                return num
            } else if let num = element as? Float {
                return Double(num)
            } else if let num = element as? Int {
                return Double(num)
            }
            return nil
        }
        if doubleArray.count == vectorValue.count {
            parameters.setArray(doubleArray, forName: key)
        }
    }
```

**Full context - your switch should look like:**

```swift
public static func getParamatersFromJson(_ json: [String: Any]) throws -> Parameters {
    let parameters = Parameters()
    
    for (key, rawValue) in json {
        guard let paramDict = rawValue as? [String: Any],
              let type = paramDict["type"] as? String,
              let value = paramDict["value"] else {
            continue
        }
        
        switch type {
        case "string":
            if let stringValue = value as? String {
                parameters.setString(stringValue, forName: key)
            }
        case "float":
            if let floatValue = value as? Float {
                parameters.setFloat(floatValue, forName: key)
            }
        case "double":
            if let doubleValue = value as? Double {
                parameters.setDouble(doubleValue, forName: key)
            }
        case "boolean":
            if let boolValue = value as? Bool {
                parameters.setBoolean(boolValue, forName: key)
            }
        case "int":
            if let intValue = value as? Int {
                parameters.setInt(intValue, forName: key)
            }
        case "long":
            if let longValue = value as? Int64 {
                parameters.setInt64(longValue, forName: key)
            }
        case "date":
            if let dateString = value as? String {
                let formatter = ISO8601DateFormatter()
                if let date = formatter.date(from: dateString) {
                    parameters.setDate(date, forName: key)
                }
            }
        // ========== ADD THIS CASE ==========
        case "vector":
            // Handle vector embedding arrays for APPROX_VECTOR_DISTANCE queries
            if let vectorValue = value as? [Double] {
                parameters.setArray(vectorValue, forName: key)
            } else if let vectorValue = value as? [NSNumber] {
                let doubleArray = vectorValue.map { $0.doubleValue }
                parameters.setArray(doubleArray, forName: key)
            } else if let vectorValue = value as? [Float] {
                let doubleArray = vectorValue.map { Double($0) }
                parameters.setArray(doubleArray, forName: key)
            } else if let vectorValue = value as? [Any] {
                let doubleArray = vectorValue.compactMap { element -> Double? in
                    if let num = element as? NSNumber {
                        return num.doubleValue
                    } else if let num = element as? Double {
                        return num
                    } else if let num = element as? Float {
                        return Double(num)
                    } else if let num = element as? Int {
                        return Double(num)
                    }
                    return nil
                }
                if doubleArray.count == vectorValue.count {
                    parameters.setArray(doubleArray, forName: key)
                }
            }
        // ====================================
        case "value":
            parameters.setValue(value, forName: key)
        default:
            break
        }
    }
    
    return parameters
}
```

---

## Step 2: Update `cblite-js` (TypeScript Layer)

### File: `cblite/src/parameters.ts`

Add a method to set vector parameters:

```typescript
/**
 * Set a vector embedding array parameter for vector similarity queries.
 * Used with APPROX_VECTOR_DISTANCE() in SQL++ queries.
 * 
 * @param name The parameter name (without $ prefix)
 * @param value The vector embedding as an array of numbers
 */
setVector(name: string, value: number[]): Parameters {
    this._parameters[name] = {
        type: 'vector',
        value: value
    };
    return this;
}
```

**Full Parameters class should include:**

```typescript
export class Parameters {
    private _parameters: { [key: string]: { type: string; value: any } } = {};

    setString(name: string, value: string): Parameters {
        this._parameters[name] = { type: 'string', value };
        return this;
    }

    setFloat(name: string, value: number): Parameters {
        this._parameters[name] = { type: 'float', value };
        return this;
    }

    setDouble(name: string, value: number): Parameters {
        this._parameters[name] = { type: 'double', value };
        return this;
    }

    setBoolean(name: string, value: boolean): Parameters {
        this._parameters[name] = { type: 'boolean', value };
        return this;
    }

    setInt(name: string, value: number): Parameters {
        this._parameters[name] = { type: 'int', value };
        return this;
    }

    setLong(name: string, value: number): Parameters {
        this._parameters[name] = { type: 'long', value };
        return this;
    }

    setDate(name: string, value: Date): Parameters {
        this._parameters[name] = { type: 'date', value: value.toISOString() };
        return this;
    }

    setValue(name: string, value: any): Parameters {
        this._parameters[name] = { type: 'value', value };
        return this;
    }

    // ========== ADD THIS METHOD ==========
    /**
     * Set a vector embedding array parameter for vector similarity queries.
     * Used with APPROX_VECTOR_DISTANCE() in SQL++ queries.
     */
    setVector(name: string, value: number[]): Parameters {
        this._parameters[name] = {
            type: 'vector',
            value: value
        };
        return this;
    }
    // =====================================

    get(): { [key: string]: { type: string; value: any } } {
        return this._parameters;
    }

    remove(name: string): Parameters {
        delete this._parameters[name];
        return this;
    }
}
```

---

## Step 3: Export `Parameters` from `cbl-reactnative`

### File: `cbl-reactnative/src/index.ts`

Make sure `Parameters` is exported:

```typescript
export { Parameters } from 'cblite-js';
```

---

## Step 4: Update Your App

### File: `database.service.ts`

Replace the `searchSimilarVectors` method to use local vector search:

```typescript
/**
 * Local vector search using CBL vector index.
 * No server required - queries the local database directly.
 */
async searchSimilarVectorsLocal(queryVector: number[], limit: number = 10): Promise<any[]> {
    if (!this.vectorsCollection || !this.database) {
        return [];
    }

    console.log('=== LOCAL VECTOR SEARCH ===');
    console.log('Query vector length:', queryVector.length);

    try {
        // SQL++ query using APPROX_VECTOR_DISTANCE function
        // This requires a vector index on the 'embedding' field
        const sql = `
            SELECT META().id, *, 
                   APPROX_VECTOR_DISTANCE(embedding, $queryVector) AS distance
            FROM catalog.vectors
            ORDER BY APPROX_VECTOR_DISTANCE(embedding, $queryVector)
            LIMIT $limit
        `;

        const queryObj = await this.database.createQuery(sql);
        
        // Set parameters using the new setVector method
        const params = new Parameters();
        params.setVector('queryVector', queryVector);
        params.setInt('limit', limit);
        queryObj.parameters = params;

        console.log('Executing local vector search...');
        const results = await queryObj.execute();
        
        console.log(`Local vector search returned ${results.length} results`);
        
        return results.map((row: any) => ({
            id: row.id,
            distance: row.distance,
            ...row.vectors
        }));
        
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
```

---

## Step 5: Create Vector Index (One-Time Setup)

The vector index creation code you already have should work. Make sure it runs after sync:

```typescript
async createVectorIndex(): Promise<void> {
    if (!this.vectorsCollection || !this.database) {
        throw new Error('Vectors collection not initialized');
    }

    const indexName = 'vectors_embedding_idx';
    
    // Check if already exists
    const existingIndexes = await this.vectorsCollection.indexes();
    if (existingIndexes.indexes?.includes(indexName)) {
        console.log('Vector index already exists');
        return;
    }

    // Create the index
    // Note: centroids should be ~sqrt(doc_count)
    // For 22 docs, use 2-5 centroids
    const vectorIndex = new VectorIndex({
        expression: 'embedding',
        dimensions: 512,           // Match your embedding model
        centroids: 2,              // Low for small dataset
        metric: DistanceMetric.Cosine,
        encoding: { type: 'scalarQuantizer', bits: ScalarQuantizerType.SQ8 },
        isLazy: true,              // Async training
    });

    await this.vectorsCollection.createIndex(indexName, vectorIndex);
    console.log('Vector index created successfully');
}
```

---

## Step 6: Full Offline Search Flow

```typescript
async performOfflineVisualSearch(imageUri: string): Promise<any[]> {
    // 1. Generate embedding locally using MobileCLIP
    const embedding = await this.generateEmbeddingLocally(imageUri);
    
    // 2. Search local CBL database
    const results = await this.searchSimilarVectorsLocal(embedding, 10);
    
    // 3. Fetch full product details
    const productIds = results.map(r => r.sku || r.id);
    const products = await this.fetchProductsBySku(productIds);
    
    // 4. Merge with distance scores
    return results.map(result => {
        const product = products.find(p => p.id === result.sku);
        return { ...product, distance: result.distance };
    });
}
```

---

## Build & Test

After making changes to the forked repos:

### 1. Build `cblite-js`:
```bash
cd cblite-js
npm install
npm run build
```

### 2. Build `cbl-js-swift`:
```bash
# This is a Swift package, just commit the changes
# It will be pulled by cbl-reactnative via Package.swift
```

### 3. Build `cbl-reactnative`:
```bash
cd cbl-reactnative
npm install
npm run build
```

### 4. Update your app to use local packages:
```json
// In cb_cko_demo_app/package.json
{
  "dependencies": {
    "cbl-reactnative": "file:../path/to/cbl-reactnative"
  }
}
```

### 5. Rebuild iOS:
```bash
cd cb_cko_demo_app
npx expo prebuild --clean
cd ios && pod install && cd ..
npx expo run:ios
```

---

## Troubleshooting

### "Vector index not trained"
- Need at least `centroids × 25` documents with embeddings
- With 2 centroids, need 50+ documents
- Try setting `isLazy: true` to defer training

### "APPROX_VECTOR_DISTANCE not recognized"
- Requires Couchbase Lite 3.3+ Enterprise
- Requires CouchbaseLiteVectorSearch extension installed

### Parameter not passed correctly
- Check that `Parameters.setVector()` is being called
- Verify the Swift `QueryHelper` has the `vector` case
- Check console logs for parameter serialization

---

## Files Changed Summary

| Repo | File | Change |
|------|------|--------|
| `cbl-js-swift` | `QueryHelper.swift` | Add `case "vector":` to switch |
| `cblite-js` | `cblite/src/parameters.ts` | Add `setVector()` method |
| `cbl-reactnative` | `src/index.ts` | Export `Parameters` (if not already) |
| Your app | `database.service.ts` | Use `searchSimilarVectorsLocal()` |
