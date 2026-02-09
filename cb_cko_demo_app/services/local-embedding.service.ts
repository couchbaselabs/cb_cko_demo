import { loadTensorflowModel, TensorflowModel } from 'react-native-fast-tflite';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import { modelManager } from './model-manager.service';
import pako from 'pako';

const MODEL_INPUT_SIZE = 256; // TFLite model expects 256x256, not 224
const EMBEDDING_DIMENSIONS = 512;
const EMBEDDING_API_URL = 'http://184.72.11.73:8000';

export class LocalEmbeddingService {
  private model: TensorflowModel | null = null;
  private loadedModelPath: string | null = null;
  private isLoading: boolean = false;
  private loadError: string | null = null;

  async loadModel(): Promise<boolean> {
    // Get the active model path from model manager
    const modelPath = await modelManager.getActiveModelPath();
    
    // If we already loaded this model, skip
    if (this.model && this.loadedModelPath === modelPath) {
      return true;
    }

    // If a different model is selected, unload current
    if (this.model && this.loadedModelPath !== modelPath) {
      console.log('Switching models...');
      this.model = null;
      this.loadedModelPath = null;
    }

    if (this.isLoading) {
      while (this.isLoading) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return this.model !== null;
    }

    this.isLoading = true;
    this.loadError = null;

    try {
      console.log('=== LOADING LOCAL CLIP MODEL ===');
      
      if (!modelPath) {
        console.log('No model selected. Go to Settings > Manage Models to download one.');
        this.loadError = 'No model selected. Please download and select a model in Settings.';
        this.isLoading = false;
        return false;
      }

      const modelInfo = await FileSystem.getInfoAsync(modelPath);
      
      if (!modelInfo.exists) {
        console.log('Model file not found at:', modelPath);
        this.loadError = 'Model file not found. Please re-download the model.';
        this.isLoading = false;
        return false;
      }

      console.log('Loading model from:', modelPath);
      
      this.model = await loadTensorflowModel({
        url: modelPath,
      } as any); // Core-ML delegation handled automatically on iOS

      this.loadedModelPath = modelPath;
      console.log('Model loaded successfully!');
      console.log('Input tensors:', JSON.stringify(this.model.inputs, null, 2));
      console.log('Output tensors:', JSON.stringify(this.model.outputs, null, 2));
      
      // Log detailed input shape info to determine CHW vs HWC
      if (this.model.inputs && this.model.inputs.length > 0) {
        const input = this.model.inputs[0];
        console.log('Input shape:', input.shape);
        console.log('Input dataType:', input.dataType);
        // If shape is [1, 3, 224, 224] -> CHW (PyTorch style)
        // If shape is [1, 224, 224, 3] -> HWC (TensorFlow style)
      }
      
      this.isLoading = false;
      return true;
    } catch (error) {
      console.error('Failed to load CLIP model:', error);
      this.loadError = String(error);
      this.isLoading = false;
      return false;
    }
  }

  isModelReady(): boolean {
    return this.model !== null;
  }

  getLoadError(): string | null {
    return this.loadError;
  }

  async generateEmbedding(imageUri: string): Promise<number[]> {
    if (!this.model) {
      const loaded = await this.loadModel();
      if (!loaded) {
        throw new Error(this.loadError || 'Failed to load model');
      }
    }

    console.log('');
    console.log('╔════════════════════════════════════════════════════════════╗');
    console.log('║          GENERATING LOCAL MOBILECLIP EMBEDDING             ║');
    console.log('╚════════════════════════════════════════════════════════════╝');
    console.log('Input image:', imageUri);
    console.log('Timestamp:', new Date().toISOString());

    try {
      // Preprocess image: resize to 224x224 and normalize
      console.log('');
      console.log('─── STEP 1: PREPROCESSING ───');
      const processedImage = await this.preprocessImage(imageUri);
      
      console.log('');
      console.log('─── STEP 2: INPUT TENSOR STATS ───');
      console.log('Tensor length:', processedImage.length);
      console.log('Expected:', 3 * MODEL_INPUT_SIZE * MODEL_INPUT_SIZE, `(${MODEL_INPUT_SIZE} x ${MODEL_INPUT_SIZE} x 3)`);
      
      // Compute tensor statistics
      let min = Infinity, max = -Infinity, sum = 0;
      for (let i = 0; i < processedImage.length; i++) {
        if (processedImage[i] < min) min = processedImage[i];
        if (processedImage[i] > max) max = processedImage[i];
        sum += processedImage[i];
      }
      const mean = sum / processedImage.length;
      console.log('Tensor min:', min.toFixed(4));
      console.log('Tensor max:', max.toFixed(4));
      console.log('Tensor mean:', mean.toFixed(4));
      console.log('First 9 values (3 pixels):', 
        Array.from(processedImage.slice(0, 9)).map(v => v.toFixed(3)).join(', '));
      
      // Run inference
      console.log('');
      console.log('─── STEP 3: RUNNING INFERENCE ───');
      
      // Model has 2 inputs:
      // - args_0: Image tensor [1, 3, 256, 256] float32
      // - args_1: Text tokens [1, 77] int64 (we'll use dummy tokens for image-only embedding)
      
      // Create dummy text tokens (empty/padding tokens)
      // Token 49406 is typically the start token, 49407 is end token, 0 is padding
      const textTokens = new BigInt64Array(77);
      textTokens[0] = BigInt(49406);  // Start token
      textTokens[1] = BigInt(49407);  // End token
      // Rest are 0 (padding)
      
      console.log('Image tensor size:', processedImage.length, '(expected:', 3 * MODEL_INPUT_SIZE * MODEL_INPUT_SIZE, ')');
      console.log('Text tokens size:', textTokens.length, '(expected: 77)');
      console.log('Text tokens first 5:', Array.from(textTokens.slice(0, 5)).map(t => t.toString()));
      
      const startTime = Date.now();
      
      const output = this.model!.runSync([processedImage, textTokens]);
      
      const inferenceTime = Date.now() - startTime;
      console.log('Inference time:', inferenceTime, 'ms');
      console.log('Output tensors count:', output.length);
      
      // Log all outputs
      for (let i = 0; i < output.length; i++) {
        const out = output[i] as Float32Array;
        console.log(`Output[${i}] length:`, out.length, 'first 3:', Array.from(out.slice(0, 3)).map(v => v.toFixed(4)));
      }

      // Extract embedding from output tensor
      const embedding = Array.from(output[0] as Float32Array);
      
      console.log('');
      console.log('─── STEP 4: RAW EMBEDDING (before L2 norm) ───');
      console.log('Raw embedding length:', embedding.length);
      console.log('Raw first 5:', embedding.slice(0, 5).map(v => v.toFixed(6)));
      console.log('Raw last 5:', embedding.slice(-5).map(v => v.toFixed(6)));
      
      // Compute L2 norm before normalization
      const l2Norm = Math.sqrt(embedding.reduce((sum, val) => sum + val * val, 0));
      console.log('L2 norm (magnitude):', l2Norm.toFixed(6));
      
      // L2 normalize the embedding (standard for CLIP)
      const normalized = this.l2Normalize(embedding);
      
      console.log('');
      console.log('─── STEP 5: NORMALIZED EMBEDDING ───');
      console.log('Normalized length:', normalized.length);
      console.log('First 10:', normalized.slice(0, 10).map(v => v.toFixed(6)));
      console.log('Last 10:', normalized.slice(-10).map(v => v.toFixed(6)));
      
      // Verify normalization
      const normCheck = Math.sqrt(normalized.reduce((sum, val) => sum + val * val, 0));
      console.log('L2 norm after normalization:', normCheck.toFixed(6), '(should be ~1.0)');
      
      console.log('');
      console.log('─── FULL LOCAL EMBEDDING JSON ───');
      console.log(JSON.stringify(normalized));
      
      // Compare with online API embedding
      console.log('');
      console.log('─── STEP 6: COMPARING WITH ONLINE API ───');
      await this.compareWithOnlineAPI(imageUri, normalized);
      
      console.log('');
      console.log('╔════════════════════════════════════════════════════════════╗');
      console.log('║                    EMBEDDING COMPLETE                      ║');
      console.log('╚════════════════════════════════════════════════════════════╝');
      console.log('');
      
      return normalized;
    } catch (error) {
      console.error('');
      console.error('╔════════════════════════════════════════════════════════════╗');
      console.error('║                  EMBEDDING FAILED                          ║');
      console.error('╚════════════════════════════════════════════════════════════╝');
      console.error('Error:', error);
      throw error;
    }
  }

  private async preprocessImage(imageUri: string): Promise<Float32Array> {
    console.log('Preprocessing image to match backend EXACTLY...');
    console.log('Cache bust timestamp:', Date.now());
    
    // Add cache-busting query param if it's a file:// URI
    const cacheBustedUri = imageUri.includes('?') 
      ? `${imageUri}&_cb=${Date.now()}` 
      : `${imageUri}?_cb=${Date.now()}`;
    
    // Step 1: Get original image dimensions
    const originalImage = await ImageManipulator.manipulateAsync(cacheBustedUri, [], {});
    const origWidth = originalImage.width;
    const origHeight = originalImage.height;
    console.log(`Original image size: ${origWidth}x${origHeight}`);
    
    // Step 2: Backend does img.thumbnail((256, 256)) FIRST
    // This resizes so the LONGEST side is at most 256, preserving aspect ratio
    const THUMBNAIL_SIZE = 256;
    let thumbWidth: number;
    let thumbHeight: number;
    if (origWidth > origHeight) {
      thumbWidth = Math.min(origWidth, THUMBNAIL_SIZE);
      thumbHeight = Math.round((origHeight / origWidth) * thumbWidth);
    } else {
      thumbHeight = Math.min(origHeight, THUMBNAIL_SIZE);
      thumbWidth = Math.round((origWidth / origHeight) * thumbHeight);
    }
    console.log(`After thumbnail(256,256): ${thumbWidth}x${thumbHeight}`);
    
    // Step 3: Then transforms.Resize(224) - resizes so SHORTEST side = 224
    let resizeWidth: number;
    let resizeHeight: number;
    if (thumbWidth < thumbHeight) {
      resizeWidth = MODEL_INPUT_SIZE;
      resizeHeight = Math.round((thumbHeight / thumbWidth) * MODEL_INPUT_SIZE);
    } else {
      resizeHeight = MODEL_INPUT_SIZE;
      resizeWidth = Math.round((thumbWidth / thumbHeight) * MODEL_INPUT_SIZE);
    }
    
    // Step 4: Center crop to 224x224 (matches transforms.CenterCrop(224))
    const cropX = Math.floor((resizeWidth - MODEL_INPUT_SIZE) / 2);
    const cropY = Math.floor((resizeHeight - MODEL_INPUT_SIZE) / 2);
    
    console.log(`After Resize(224): ${resizeWidth}x${resizeHeight}, crop at: (${cropX}, ${cropY})`);
    
    // Apply all transforms: thumbnail -> resize -> center crop
    // Note: We combine thumbnail + resize into a single resize to final dimensions
    const manipResult = await ImageManipulator.manipulateAsync(
      cacheBustedUri,
      [
        // First apply thumbnail(256, 256) - resize longest side to 256
        { resize: { width: thumbWidth, height: thumbHeight } },
      ],
      { format: ImageManipulator.SaveFormat.PNG }
    );
    
    // Then apply Resize(224) + CenterCrop(224)
    const finalResult = await ImageManipulator.manipulateAsync(
      manipResult.uri,
      [
        { resize: { width: resizeWidth, height: resizeHeight } },
        { crop: { originX: cropX, originY: cropY, width: MODEL_INPUT_SIZE, height: MODEL_INPUT_SIZE } },
      ],
      { format: ImageManipulator.SaveFormat.PNG, base64: true }
    );

    if (!finalResult.base64) {
      throw new Error('Failed to get base64 image data');
    }

    console.log(`Processed image size: ${finalResult.width}x${finalResult.height}`);
    
    // Convert PNG base64 to float32 tensor
    const pixelData = await this.pngBase64ToFloat32Array(finalResult.base64);
    
    return pixelData;
  }

  private async pngBase64ToFloat32Array(base64: string): Promise<Float32Array> {
    // Decode base64 to bytes
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // Parse PNG to get raw RGB pixels
    // PNG format: signature (8 bytes) + chunks
    // We need to find IDAT chunks and decompress them
    // For simplicity, we'll use a JavaScript PNG decoder approach
    
    const rgbPixels = await this.decodePNGToRGB(bytes);
    
    // MobileCLIP preprocessing (from Apple README):
    // - RGB color space (not BGR)
    // - float32
    // - Divide by 255.0 (scale to [0,1])
    // - NO normalization for MobileCLIP-S1/S2/B: mean=(0,0,0), std=(1,1,1)
    //
    // NOTE: The TFLite model from HuggingFace (256x256 input) may have different
    // requirements than the official Apple model (224x224 input).
    // Toggle USE_CLIP_NORMALIZATION based on which model you're using.
    
    const USE_CLIP_NORMALIZATION = true; // Set to false for official Apple model
    
    // CLIP normalization values (only used if USE_CLIP_NORMALIZATION is true)
    const CLIP_MEAN = USE_CLIP_NORMALIZATION ? [0.48145466, 0.4578275, 0.40821073] : [0, 0, 0];
    const CLIP_STD = USE_CLIP_NORMALIZATION ? [0.26862954, 0.26130258, 0.27577711] : [1, 1, 1];
    
    console.log('Using normalization:', USE_CLIP_NORMALIZATION ? 'CLIP ImageNet' : 'None (Apple default)');
    
    // Model expects CHW layout: [1, 3, 256, 256] based on input tensor shape
    const numPixels = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
    const inputData = new Float32Array(3 * numPixels); // CHW layout
    
    for (let i = 0; i < numPixels; i++) {
      // Scale to [0,1]
      const r = rgbPixels[i * 3] / 255.0;
      const g = rgbPixels[i * 3 + 1] / 255.0;
      const b = rgbPixels[i * 3 + 2] / 255.0;
      
      // Apply normalization: (pixel - mean) / std
      const rNorm = (r - CLIP_MEAN[0]) / CLIP_STD[0];
      const gNorm = (g - CLIP_MEAN[1]) / CLIP_STD[1];
      const bNorm = (b - CLIP_MEAN[2]) / CLIP_STD[2];
      
      // CHW layout: all R values, then all G values, then all B values
      inputData[i] = rNorm;                    // R channel at index 0 to numPixels-1
      inputData[numPixels + i] = gNorm;        // G channel at index numPixels to 2*numPixels-1
      inputData[2 * numPixels + i] = bNorm;    // B channel at index 2*numPixels to 3*numPixels-1
    }
    
    console.log('Created CHW tensor, size:', inputData.length);
    console.log('Sample values (R[0], G[0], B[0]):', inputData[0].toFixed(4), inputData[numPixels].toFixed(4), inputData[2*numPixels].toFixed(4));
    return inputData;
  }

  private async decodePNGToRGB(pngBytes: Uint8Array): Promise<Uint8Array> {
    // Simple PNG decoder for RGBA -> RGB extraction
    // PNG structure: 8-byte signature, then chunks (length, type, data, crc)
    
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < 8; i++) {
      if (pngBytes[i] !== signature[i]) {
        throw new Error('Invalid PNG signature');
      }
    }

    let offset = 8;
    let width = 0;
    let height = 0;
    const compressedData: number[] = [];
    
    while (offset < pngBytes.length) {
      const length = (pngBytes[offset] << 24) | (pngBytes[offset + 1] << 16) | 
                     (pngBytes[offset + 2] << 8) | pngBytes[offset + 3];
      offset += 4;
      
      const type = String.fromCharCode(pngBytes[offset], pngBytes[offset + 1], 
                                        pngBytes[offset + 2], pngBytes[offset + 3]);
      offset += 4;
      
      if (type === 'IHDR') {
        width = (pngBytes[offset] << 24) | (pngBytes[offset + 1] << 16) | 
                (pngBytes[offset + 2] << 8) | pngBytes[offset + 3];
        height = (pngBytes[offset + 4] << 24) | (pngBytes[offset + 5] << 16) | 
                 (pngBytes[offset + 6] << 8) | pngBytes[offset + 7];
        console.log(`PNG dimensions: ${width}x${height}`);
      } else if (type === 'IDAT') {
        for (let i = 0; i < length; i++) {
          compressedData.push(pngBytes[offset + i]);
        }
      } else if (type === 'IEND') {
        break;
      }
      
      offset += length + 4; // data + CRC
    }

    // Decompress using pako
    const compressed = new Uint8Array(compressedData);
    const decompressed = this.inflate(compressed);
    
    // Unfilter PNG data (handle row filters)
    const bytesPerPixel = 4; // RGBA
    const unfiltered = this.unfilterPNG(decompressed, width, height, bytesPerPixel);
    
    // Convert from RGBA to RGB
    const rgbPixels = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      rgbPixels[i * 3] = unfiltered[i * 4];         // R
      rgbPixels[i * 3 + 1] = unfiltered[i * 4 + 1]; // G
      rgbPixels[i * 3 + 2] = unfiltered[i * 4 + 2]; // B
      // Skip alpha channel
    }
    
    return rgbPixels;
  }

  private inflate(compressed: Uint8Array): Uint8Array {
    // Use pako for zlib decompression
    return pako.inflate(compressed);
  }

  private unfilterPNG(
    filtered: Uint8Array,
    width: number,
    height: number,
    bytesPerPixel: number
  ): Uint8Array {
    // PNG uses row filters that need to be reversed
    const stride = width * bytesPerPixel;
    const result = new Uint8Array(width * height * bytesPerPixel);
    
    for (let y = 0; y < height; y++) {
      const filterType = filtered[y * (stride + 1)];
      const rowStart = y * (stride + 1) + 1;
      const outRowStart = y * stride;
      
      for (let x = 0; x < stride; x++) {
        const raw = filtered[rowStart + x];
        let left = 0;
        let up = 0;
        let upLeft = 0;
        
        if (x >= bytesPerPixel) {
          left = result[outRowStart + x - bytesPerPixel];
        }
        if (y > 0) {
          up = result[outRowStart - stride + x];
          if (x >= bytesPerPixel) {
            upLeft = result[outRowStart - stride + x - bytesPerPixel];
          }
        }
        
        let value: number;
        switch (filterType) {
          case 0: // None
            value = raw;
            break;
          case 1: // Sub
            value = (raw + left) & 0xFF;
            break;
          case 2: // Up
            value = (raw + up) & 0xFF;
            break;
          case 3: // Average
            value = (raw + Math.floor((left + up) / 2)) & 0xFF;
            break;
          case 4: // Paeth
            value = (raw + this.paethPredictor(left, up, upLeft)) & 0xFF;
            break;
          default:
            value = raw;
        }
        
        result[outRowStart + x] = value;
      }
    }
    
    return result;
  }

  private paethPredictor(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  }

  private l2Normalize(vector: number[]): number[] {
    const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
    if (norm === 0) return vector;
    return vector.map((val) => val / norm);
  }

  private async compareWithOnlineAPI(imageUri: string, localEmbedding: number[]): Promise<void> {
    try {
      console.log('Fetching online embedding for comparison...');
      
      let onlineEmbedding: number[];
      
      if (imageUri.startsWith('http://') || imageUri.startsWith('https://')) {
        const response = await fetch(`${EMBEDDING_API_URL}/vectorize-image`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_url: imageUri }),
        });
        
        if (!response.ok) {
          console.log('Online API failed with status:', response.status);
          return;
        }
        
        const data = await response.json();
        onlineEmbedding = data.vector?.metadata?.[0]?.embedding;
      } else {
        // For local files, skip comparison
        console.log('Local file - skipping online comparison (would need file upload)');
        return;
      }
      
      if (!onlineEmbedding || onlineEmbedding.length !== localEmbedding.length) {
        console.log('Online embedding invalid or length mismatch');
        return;
      }
      
      console.log('');
      console.log('╔════════════════════════════════════════════════════════════╗');
      console.log('║              LOCAL vs ONLINE EMBEDDING COMPARISON          ║');
      console.log('╚════════════════════════════════════════════════════════════╝');
      
      // Cosine similarity
      let dotProduct = 0;
      let localNorm = 0;
      let onlineNorm = 0;
      for (let i = 0; i < localEmbedding.length; i++) {
        dotProduct += localEmbedding[i] * onlineEmbedding[i];
        localNorm += localEmbedding[i] * localEmbedding[i];
        onlineNorm += onlineEmbedding[i] * onlineEmbedding[i];
      }
      const cosineSimilarity = dotProduct / (Math.sqrt(localNorm) * Math.sqrt(onlineNorm));
      
      // Euclidean distance
      let euclidean = 0;
      for (let i = 0; i < localEmbedding.length; i++) {
        euclidean += Math.pow(localEmbedding[i] - onlineEmbedding[i], 2);
      }
      euclidean = Math.sqrt(euclidean);
      
      // Find max difference indices
      const differences: { idx: number; local: number; online: number; diff: number }[] = [];
      for (let i = 0; i < localEmbedding.length; i++) {
        differences.push({
          idx: i,
          local: localEmbedding[i],
          online: onlineEmbedding[i],
          diff: Math.abs(localEmbedding[i] - onlineEmbedding[i]),
        });
      }
      differences.sort((a, b) => b.diff - a.diff);
      
      console.log('');
      console.log('SIMILARITY METRICS:');
      console.log(`  Cosine Similarity: ${(cosineSimilarity * 100).toFixed(2)}%`);
      console.log(`  Euclidean Distance: ${euclidean.toFixed(6)}`);
      console.log(`  Cosine Distance: ${(1 - cosineSimilarity).toFixed(6)}`);
      
      console.log('');
      console.log('FIRST 10 VALUES COMPARISON:');
      console.log('  Index |    Local     |    Online    |    Diff');
      console.log('  ------|--------------|--------------|------------');
      for (let i = 0; i < 10; i++) {
        const local = localEmbedding[i];
        const online = onlineEmbedding[i];
        const diff = local - online;
        console.log(`  ${i.toString().padStart(5)} | ${local.toFixed(6).padStart(12)} | ${online.toFixed(6).padStart(12)} | ${diff.toFixed(6).padStart(10)}`);
      }
      
      console.log('');
      console.log('TOP 10 LARGEST DIFFERENCES:');
      console.log('  Index |    Local     |    Online    |   AbsDiff');
      console.log('  ------|--------------|--------------|------------');
      for (let i = 0; i < 10; i++) {
        const d = differences[i];
        console.log(`  ${d.idx.toString().padStart(5)} | ${d.local.toFixed(6).padStart(12)} | ${d.online.toFixed(6).padStart(12)} | ${d.diff.toFixed(6).padStart(10)}`);
      }
      
      console.log('');
      console.log('ONLINE EMBEDDING (first 20):');
      console.log(onlineEmbedding.slice(0, 20).map(v => v.toFixed(6)));
      
      console.log('');
      console.log('LOCAL EMBEDDING (first 20):');
      console.log(localEmbedding.slice(0, 20).map(v => v.toFixed(6)));
      
      // Suggest what might be wrong based on similarity
      console.log('');
      console.log('DIAGNOSIS:');
      if (cosineSimilarity > 0.99) {
        console.log('  ✅ Embeddings are nearly identical! Preprocessing matches.');
      } else if (cosineSimilarity > 0.95) {
        console.log('  ⚠️ Embeddings are similar but not exact. Minor preprocessing difference.');
      } else if (cosineSimilarity > 0.8) {
        console.log('  ⚠️ Moderate difference. Check: resize interpolation, crop alignment, normalization order.');
      } else if (cosineSimilarity > 0.5) {
        console.log('  ❌ Significant difference. Check: image format, color space, normalization values.');
      } else if (cosineSimilarity > 0) {
        console.log('  ❌ Large difference. Check: CHW vs HWC, RGB vs BGR, different model weights.');
      } else {
        console.log('  ❌ Negative similarity! Check: tensor layout completely wrong or different model.');
      }
      
    } catch (error) {
      console.log('Comparison failed:', error);
    }
  }

  async downloadModel(progressCallback?: (progress: number) => void): Promise<boolean> {
    const modelsDir = `${FileSystem.documentDirectory}models/`;
    const modelPath = `${modelsDir}clip-vit-base-patch32.tflite`;
    
    // Create models directory if it doesn't exist
    const dirInfo = await FileSystem.getInfoAsync(modelsDir);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(modelsDir, { intermediates: true });
    }

    // Check if model already exists
    const modelInfo = await FileSystem.getInfoAsync(modelPath);
    if (modelInfo.exists) {
      console.log('Model already downloaded');
      return true;
    }

    // TODO: Add your model download URL here
    // You can host the TFLite model on your own server or use a public URL
    const MODEL_DOWNLOAD_URL = 'https://your-server.com/models/clip-vit-base-patch32.tflite';
    
    console.log('Downloading CLIP model...');
    
    try {
      const downloadResult = await FileSystem.downloadAsync(
        MODEL_DOWNLOAD_URL,
        modelPath,
        {
          md5: false,
        }
      );

      if (downloadResult.status === 200) {
        console.log('Model downloaded successfully');
        progressCallback?.(1.0);
        return true;
      } else {
        console.error('Model download failed with status:', downloadResult.status);
        return false;
      }
    } catch (error) {
      console.error('Model download error:', error);
      return false;
    }
  }
}

export const localEmbeddingService = new LocalEmbeddingService();
