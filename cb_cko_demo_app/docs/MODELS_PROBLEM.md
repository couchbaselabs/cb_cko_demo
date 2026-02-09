Based on what we've discovered:

| Aspect | Mobile Device | Online Endpoint |
|--------|---------------|-----------------|
| **Model File** | `mobileclip_s1_datacompdr_last.tflite` | `mobileclip_s1_cpu.pt` |
| **Source** | [HuggingFace (anton96vice)](https://huggingface.co/anton96vice/mobileclip2_tflite) | Backend server (TorchScript) |
| **Format** | TFLite | TorchScript (.pt) |
| **Input Size** | **256×256** | **224×224** |
| **Normalization** | Unknown (likely CLIP) | None (just /255) |
| **Converter** | Third-party conversion | Custom trace of Apple model |

**They are different models** - even though both are "MobileCLIP-S1", the TFLite version from HuggingFace was converted by a third party with different settings (256×256 input vs 224×224).

To match embeddings, you need **the same model on both sides**. Options:

1. **Convert the backend's `.pt` to TFLite** (requires the exact `mobileclip_s1_cpu.pt` file)
2. **Use Apple's official CoreML model** on mobile (requires native module)
3. **Use the online API** for all embeddings