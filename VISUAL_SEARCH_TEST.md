# Visual Search Testing Guide

## Overview

This document outlines the step-by-step implementation and testing plan for the visual product search feature. The goal is to:

1. Take a picture of a part (e.g., a wrench)
2. Generate a vector embedding from the image
3. Query the Couchbase Lite `vectors` collection using vector similarity search
4. Return matching products

## Test Document

For testing, we use a wrench image with document ID `img:00001`.

**Test Image URL:** https://www.protoolreviews.com/wp-content/uploads/2016/09/Wrench-Up-Close.jpg

---

## Step-by-Step Implementation

### Step 1: Create Test Document in myItems

Create a dummy document to simulate a captured image.

**Document ID:** `img:00001`

**Document Structure:**
```json
{
  "owner": "test_user",
  "name": "Test Wrench",
  "type": "myItem",
  "createdAt": "2024-12-12T00:00:00.000Z",
  "imageUrl": "https://www.protoolreviews.com/wp-content/uploads/2016/09/Wrench-Up-Close.jpg",
  "embedding": null,
  "status": "pending_embedding"
}
```

**How to recreate:**
1. Use the "Create Test Doc" button in Settings (dev mode)
2. Or call `databaseService.createTestMyItem()` programmatically

---

### Step 2: Generate Image Embedding

Convert the image to a vector using an ML model.

**Options:**

| Approach | Model | Dimensions | Size | Pros | Cons |
|----------|-------|------------|------|------|------|
| A. ExecuTorch CLIP | clip-vit-base-patch32 | 512 | ~352 MB | Same space as text embeddings | Large model |
| B. TensorFlow Lite | MobileNet V3 | 1024 | ~15 MB | Small, fast | Image-only |
| C. Remote API | OpenAI CLIP | 512 | 0 MB | No local model | Requires network |
| D. Mock Vector | Hardcoded | 512 | 0 MB | For testing | Not real |

**For initial testing, use Option D (Mock Vector):**
```typescript
// Generate a deterministic mock embedding for testing
function generateMockEmbedding(seed: string): number[] {
  const embedding = new Array(512).fill(0);
  for (let i = 0; i < 512; i++) {
    embedding[i] = Math.sin(seed.charCodeAt(i % seed.length) + i) * 0.5;
  }
  return embedding;
}
```

---

### Step 3: Create Vector Index

Before querying, ensure the `vectors` collection has a vector index.

**Index Configuration:**
```typescript
import { VectorIndexConfiguration, VectorEncoding, DistanceMetric } from 'cbl-reactnative';

const vectorIndexConfig = new VectorIndexConfiguration(
  'embedding',    // expression - field containing the vector
  512,            // dimensions - must match your embedding model
  100             // centroids - approx sqrt(num_documents)
);
vectorIndexConfig.setMetric(DistanceMetric.COSINE);

await vectorsCollection.createIndex('vectors_embedding_idx', vectorIndexConfig);
```

---

### Step 4: Query Similar Vectors

Use `APPROX_VECTOR_DISTANCE()` to find similar items.

**Query:**
```sql
SELECT META().id, *, APPROX_VECTOR_DISTANCE(embedding, $queryVector) AS distance
FROM catalog.vectors
WHERE APPROX_VECTOR_DISTANCE(embedding, $queryVector) < 0.5
ORDER BY distance
LIMIT 10
```

**Implementation:**
```typescript
async function searchSimilarProducts(queryVector: number[]): Promise<any[]> {
  const query = `
    SELECT META().id, *, APPROX_VECTOR_DISTANCE(embedding, $queryVector) AS distance
    FROM catalog.vectors
    ORDER BY APPROX_VECTOR_DISTANCE(embedding, $queryVector)
    LIMIT 10
  `;
  
  const resultSet = await database.createQuery(query);
  resultSet.setParameters({ queryVector });
  const results = await resultSet.execute();
  return results;
}
```

---

### Step 5: Link to Products

The `vectors` collection contains embeddings with references to products. Join results with `products` collection.

**Expected vectors document structure:**
```json
{
  "product_id": "pump_001",
  "embedding": [0.123, -0.456, ...],
  "created_at": "2024-01-01T00:00:00Z"
}
```

---

## Testing Checklist

### Phase 1: Document Creation ✅
- [x] Add `createTestMyItem()` function to DatabaseService
- [x] Add "Create Test Doc" button to Settings page
- [x] Update My Items to show imageUrl thumbnail and status
- [ ] Verify document appears in My Items list (TEST badge)
- [ ] Document ID is `img:00001`

### Phase 2: Embedding Generation ✅
- [x] Start with mock embedding for testing
- [x] Add `updateItemEmbedding()` function
- [x] Add "Generate Mock Embedding" button to Settings
- [x] Store embedding in document (512 dimensions)
- [ ] Integrate real ML model (CLIP or MobileNet) - future

### Phase 3: Vector Search ⚠️
- [x] Implement `searchSimilarVectors()` query
- [x] Add `getTestDocEmbedding()` function
- [x] Add `searchWithTestDoc()` convenience function
- [x] Add "Test Vector Search" button (blue) to Settings
- [x] Display results in modal with rank, ID, distance
- [x] Test with actual synced vectors data

**⚠️ LIMITATION:** cbl-reactnative v0.6.3 does NOT support `APPROX_VECTOR_DISTANCE()` yet.
Vector search is still in beta for native platforms and not exposed in the React Native plugin.
See: https://cbl-reactnative.dev/ (Limitations section)

Current implementation returns vectors without distance calculation.

### Phase 4: End-to-End 🚧
- [ ] Camera capture → embedding → search → results
- [ ] Display matching products with similarity scores
- [ ] Handle no matches found

---

## Utility Functions Needed

```typescript
// DatabaseService additions:

// 1. Create test document
async createTestMyItem(): Promise<string>

// 2. Delete test document (for reset)
async deleteTestMyItem(): Promise<void>

// 3. Update embedding on a myItem
async updateMyItemEmbedding(docId: string, embedding: number[]): Promise<void>

// 4. Search similar vectors
async searchSimilarVectors(queryVector: number[], limit?: number): Promise<any[]>

// 5. Check/create vector index
async ensureVectorIndex(): Promise<void>
```

---

## Quick Reset for Testing

To reset and recreate the test document:

1. Go to Settings page
2. Tap "Delete Test Doc" (if exists)
3. Tap "Create Test Doc"
4. Verify in My Items

Or programmatically:
```typescript
await databaseService.deleteTestMyItem();
await databaseService.createTestMyItem();
```

---

## References

- [CBL React Native Docs](https://cbl-reactnative.dev/)
- [CBL Vector Search (Swift)](https://docs.couchbase.com/couchbase-lite/current/swift/working-with-vector-search.html)
- [CLIP Model for React Native](https://huggingface.co/software-mansion/react-native-executorch-clip-vit-base-patch32)
