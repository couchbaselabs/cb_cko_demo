import { loadTensorflowModel, TensorflowModel } from 'react-native-fast-tflite';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import { modelManager } from './model-manager.service';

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
        delegate: 'core-ml', // Use CoreML on iOS for GPU acceleration
      });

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
      
      console.log('Embedding dimensions:', normalized.length);
      console.log('First 5 values:', normalized.slice(0, 5));
      
      return normalized;
    } catch (error) {
      console.error('Embedding generation failed:', error);
      throw error;
    }
  }

  private async preprocessImage(imageUri: string): Promise<Float32Array> {
    console.log('Preprocessing image...');
    
    // Resize image to model input size (224x224)
    const manipResult = await ImageManipulator.manipulateAsync(
      imageUri,
      [{ resize: { width: MODEL_INPUT_SIZE, height: MODEL_INPUT_SIZE } }],
      { format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );

    if (!manipResult.base64) {
      throw new Error('Failed to get base64 image data');
    }

    // Convert base64 to pixel data
    // The model expects RGB normalized to [-1, 1] or [0, 1] depending on model
    const pixelData = await this.base64ToFloat32Array(manipResult.base64);
    
    return pixelData;
  }

  private async base64ToFloat32Array(base64: string): Promise<Float32Array> {
    // Decode base64 to bytes
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // JPEG decoding is complex - for now we'll use a simplified approach
    // In production, you'd use a proper JPEG decoder or work with raw RGB
    
    // Create input tensor: [1, 224, 224, 3] normalized RGB
    const numPixels = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 3;
    const inputData = new Float32Array(numPixels);
    
    // CLIP normalization: ImageNet mean/std
    // mean = [0.48145466, 0.4578275, 0.40821073]
    // std = [0.26862954, 0.26130258, 0.27577711]
    const mean = [0.48145466, 0.4578275, 0.40821073];
    const std = [0.26862954, 0.26130258, 0.27577711];
    
    // For now, generate placeholder data - in real implementation
    // you'd properly decode the JPEG and extract RGB values
    // This is a TODO for proper implementation with vision-camera-resize-plugin
    // or a native image processing module
    
    for (let i = 0; i < MODEL_INPUT_SIZE * MODEL_INPUT_SIZE; i++) {
      for (let c = 0; c < 3; c++) {
        // Normalized value: (pixel/255 - mean) / std
        const pixelValue = 0.5; // Placeholder
        inputData[i * 3 + c] = (pixelValue - mean[c]) / std[c];
      }
    }
    
    console.log('Created input tensor of size:', inputData.length);
    return inputData;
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
