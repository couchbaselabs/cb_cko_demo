import { loadTensorflowModel, TensorflowModel } from 'react-native-fast-tflite';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import { modelManager } from './model-manager.service';
import pako from 'pako';

const MODEL_INPUT_SIZE = 224;
const EMBEDDING_DIMENSIONS = 512;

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
      console.log('Input tensors:', this.model.inputs);
      console.log('Output tensors:', this.model.outputs);
      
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

    console.log('=== GENERATING LOCAL EMBEDDING ===');
    console.log('Input image:', imageUri);

    try {
      // Preprocess image: resize to 224x224 and normalize
      const processedImage = await this.preprocessImage(imageUri);
      
      // Run inference
      console.log('Running CLIP inference...');
      const startTime = Date.now();
      
      const output = this.model!.runSync([processedImage]);
      
      const inferenceTime = Date.now() - startTime;
      console.log(`Inference completed in ${inferenceTime}ms`);

      // Extract embedding from output tensor
      const embedding = Array.from(output[0] as Float32Array);
      
      // L2 normalize the embedding (standard for CLIP)
      const normalized = this.l2Normalize(embedding);
      
      console.log('=== LOCAL MOBILECLIP EMBEDDING ===');
      console.log('Embedding dimensions:', normalized.length);
      console.log('First 10 values:', normalized.slice(0, 10));
      console.log('Last 10 values:', normalized.slice(-10));
      console.log('Full embedding (JSON):');
      console.log(JSON.stringify(normalized));
      console.log('=================================');
      
      return normalized;
    } catch (error) {
      console.error('Embedding generation failed:', error);
      throw error;
    }
  }

  private async preprocessImage(imageUri: string): Promise<Float32Array> {
    console.log('Preprocessing image to match backend...');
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
    
    // Step 2: Resize so shortest side = 224 (matches transforms.Resize(224))
    let resizeWidth: number;
    let resizeHeight: number;
    if (origWidth < origHeight) {
      resizeWidth = MODEL_INPUT_SIZE;
      resizeHeight = Math.round((origHeight / origWidth) * MODEL_INPUT_SIZE);
    } else {
      resizeHeight = MODEL_INPUT_SIZE;
      resizeWidth = Math.round((origWidth / origHeight) * MODEL_INPUT_SIZE);
    }
    
    // Step 3: Resize then center crop to 224x224 (matches transforms.CenterCrop(224))
    const cropX = Math.floor((resizeWidth - MODEL_INPUT_SIZE) / 2);
    const cropY = Math.floor((resizeHeight - MODEL_INPUT_SIZE) / 2);
    
    console.log(`Resize to: ${resizeWidth}x${resizeHeight}, crop at: (${cropX}, ${cropY})`);
    
    const manipResult = await ImageManipulator.manipulateAsync(
      cacheBustedUri,
      [
        { resize: { width: resizeWidth, height: resizeHeight } },
        { crop: { originX: cropX, originY: cropY, width: MODEL_INPUT_SIZE, height: MODEL_INPUT_SIZE } },
      ],
      { format: ImageManipulator.SaveFormat.PNG, base64: true }
    );

    if (!manipResult.base64) {
      throw new Error('Failed to get base64 image data');
    }

    console.log(`Processed image size: ${manipResult.width}x${manipResult.height}`);
    
    // Convert PNG base64 to float32 tensor
    const pixelData = await this.pngBase64ToFloat32Array(manipResult.base64);
    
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
    
    // Backend preprocessing (MUST MATCH EXACTLY):
    // - RGB color space (not BGR)
    // - float32
    // - Divide by 255.0 (scale to [0,1])
    // - NO ImageNet mean/std normalization
    //
    // TFLite models typically expect HWC layout: [224, 224, 3]
    // PyTorch/ONNX models expect CHW layout: [3, 224, 224]
    // We'll use HWC for TFLite compatibility
    
    const numPixels = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
    const inputData = new Float32Array(3 * numPixels); // HWC layout
    
    for (let i = 0; i < numPixels; i++) {
      const r = rgbPixels[i * 3] / 255.0;
      const g = rgbPixels[i * 3 + 1] / 255.0;
      const b = rgbPixels[i * 3 + 2] / 255.0;
      
      // HWC layout: interleaved RGB for each pixel
      inputData[i * 3] = r;
      inputData[i * 3 + 1] = g;
      inputData[i * 3 + 2] = b;
    }
    
    console.log('Created HWC tensor of size:', inputData.length);
    console.log('Sample values (first pixel RGB):', inputData[0], inputData[1], inputData[2]);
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
