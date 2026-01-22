# Embedding Dimension Mismatch: Mobile vs Server

## The Problem

The visual search feature requires **vector embeddings** - numerical representations of images that capture semantic meaning. For similarity search to work, **both the query embedding and indexed embeddings must have the same dimensions**.

### Current State

| Component | Embedding Model | Dimensions | Notes |
|-----------|-----------------|------------|-------|
| **Server/API** | OpenAI CLIP (or similar) | **1536** | Used to index products in Couchbase |
| **Mobile (MobileCLIP S1)** | Apple MobileCLIP | **512** | Optimized for on-device inference |

**Result:** The mobile-generated 512-dim embeddings cannot be compared against the server's 1536-dim indexed vectors. The vector search API returns errors or zero results.

---

## Why This Matters

Vector similarity search (cosine similarity, dot product, etc.) requires:
```
dim(query_vector) == dim(indexed_vector)
```

A 512-dimensional vector and a 1536-dimensional vector live in completely different mathematical spaces - they cannot be directly compared.

---

## Options to Resolve

### Option 1: Re-embed on the Server (Recommended) ✅

**Change the server-side embedding model to output 512 dimensions.**

| Pros | Cons |
|------|------|
| MobileCLIP is state-of-the-art for its size | Requires re-indexing all products |
| Consistent embeddings online & offline | One-time migration effort |
| Smaller vectors = faster search & less storage | |
| Apple-optimized, battle-tested | |

**Steps:**
1. Replace server embedding model with MobileCLIP (or compatible 512-dim model)
2. Re-run embedding generation for all product images
3. Update Couchbase vector index with new 512-dim embeddings
4. Mobile and server now produce compatible embeddings

**Recommended models for server:**
- `apple/mobileclip-s1` - Same as mobile app
- `openai/clip-vit-base-patch32` - Original CLIP, 512-dim
- `laion/CLIP-ViT-B-32` - Open-source alternative

### Option 2: Find a 1536-dim Mobile Model ❌

**Try to find a mobile-optimized model that outputs 1536 dimensions.**

| Pros | Cons |
|------|------|
| No server changes needed | Very few 1536-dim models exist |
| | Large models (500MB+) don't fit well on mobile |
| | Poor inference performance on device |
| | Battery drain, memory pressure |

**Why this is hard:**
- 1536-dim models are typically large transformer models (ViT-L, etc.)
- These require 4-10x more compute than 512-dim variants
- Mobile devices struggle with models >100MB
- No well-maintained TFLite/CoreML exports exist for 1536-dim CLIP

### Option 3: Dimension Reduction ⚠️

**Use PCA or learned projection to convert 512 → 1536 or 1536 → 512.**

| Pros | Cons |
|------|------|
| Avoids full re-indexing | Loses semantic information |
| | Requires training a projection matrix |
| | Degraded search quality |
| | Additional complexity |

**Not recommended** - projection loses the semantic structure that makes embeddings useful.

### Option 4: Hybrid Mode (Current Implementation) 🔄

**Use online embeddings when connected, fallback to mock/degraded offline.**

| Pros | Cons |
|------|------|
| Works today with no changes | Offline mode doesn't provide real results |
| | Defeats purpose of offline-first architecture |

---

## Recommendation

**Go with Option 1: Re-embed on the server using MobileCLIP or CLIP ViT-B/32 (512-dim).**

### Why server-side change is easier:

1. **One-time effort**: Re-indexing is a batch job that runs once
2. **No mobile constraints**: Server has unlimited compute/memory
3. **Consistency**: Same model = identical embeddings = perfect offline/online parity
4. **Future-proof**: 512-dim is the standard for efficient CLIP variants
5. **Storage savings**: 512-dim vectors are 3x smaller than 1536-dim

### Migration Plan

```
1. Deploy MobileCLIP (or CLIP ViT-B/32) on embedding server
2. Create new vector collection with 512-dim index
3. Batch process all product images → new embeddings
4. Verify search quality with test queries
5. Switch production to new index
6. Update mobile app to use local MobileCLIP
7. Both online and offline now work with same embedding space
```

---

## Technical Details

### MobileCLIP S1 Specifications
- **Dimensions**: 512
- **Model size**: ~25MB (quantized TFLite)
- **Inference time**: 10-50ms on modern mobile devices
- **Architecture**: Optimized ViT with knowledge distillation
- **Source**: Apple ML Research

### Embedding API Change Required

Current (1536-dim):
```python
# Server currently uses something like:
from openai import OpenAI
embedding = client.embeddings.create(model="text-embedding-3-small", ...)  # 1536-dim
```

Proposed (512-dim):
```python
# Change to CLIP ViT-B/32 or MobileCLIP:
import open_clip
model, preprocess = open_clip.create_model_from_pretrained('ViT-B-32')
embedding = model.encode_image(image)  # 512-dim
```

---

## Summary

| Approach | Effort | Result |
|----------|--------|--------|
| Re-embed server with 512-dim | Medium (one-time) | ✅ Full offline support |
| Find 1536-dim mobile model | High (may not exist) | ❌ Likely not feasible |
| Dimension projection | Medium | ⚠️ Degraded quality |
| Keep hybrid (online only) | None | 🔄 No true offline |

**Bottom line**: The path of least resistance is updating the server embedding pipeline to use a 512-dimensional model. This is a one-time infrastructure change that enables true offline visual search on mobile.
