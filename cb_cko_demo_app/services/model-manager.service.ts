import * as FileSystem from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ModelInfo {
  id: string;
  name: string;
  url: string;
  size: string;
  dimensions: number;
  description: string;
  isDownloaded: boolean;
  downloadProgress?: number;
  filePath?: string;
}

const STORAGE_KEY = '@downloaded_models';
const ACTIVE_MODEL_KEY = '@active_model';
const MODELS_DIR = `${FileSystem.documentDirectory}models/`;

// HuggingFace base URL for MobileCLIP TFLite models
const HF_BASE = 'https://huggingface.co/anton96vice/mobileclip2_tflite/resolve/main';

// Curated list of mobile-optimized CLIP models (quantized, small footprint)
// Models from: https://huggingface.co/anton96vice/mobileclip2_tflite
export const AVAILABLE_MODELS: Omit<ModelInfo, 'isDownloaded' | 'filePath'>[] = [
  {
    id: 'mobileclip-s1',
    name: 'MobileCLIP S1',
    url: `${HF_BASE}/mobileclip_s1_datacompdr_last.tflite`,
    size: '~25MB',
    dimensions: 512,
    description: 'Apple MobileCLIP S1 - Good balance of speed and accuracy.',
  },
  {
    id: 'mobileclip-s2',
    name: 'MobileCLIP S2',
    url: `${HF_BASE}/mobileclip_s2_datacompdr_last.tflite`,
    size: '~35MB',
    dimensions: 512,
    description: 'Apple MobileCLIP S2 - Better accuracy, slightly larger.',
  },
  {
    id: 'mobileclip-b',
    name: 'MobileCLIP B (Base)',
    url: `${HF_BASE}/mobileclip_b_datacompdr_last.tflite`,
    size: '~90MB',
    dimensions: 512,
    description: 'MobileCLIP Base variant. Best accuracy but larger size.',
  },
  {
    id: 'mobileclip-b-lt',
    name: 'MobileCLIP B-LT',
    url: `${HF_BASE}/mobileclip_b_datacompdr_lt_last.tflite`,
    size: '~45MB',
    dimensions: 512,
    description: 'MobileCLIP Base LightWeight. Good accuracy, optimized size.',
  },
  {
    id: 'custom',
    name: 'Custom Model',
    url: '',
    size: 'varies',
    dimensions: 512,
    description: 'Enter your own model URL. Must be TFLite format.',
  },
];

class ModelManagerService {
  async initialize(): Promise<void> {
    const dirInfo = await FileSystem.getInfoAsync(MODELS_DIR);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(MODELS_DIR, { intermediates: true });
    }
  }

  async getDownloadedModels(): Promise<string[]> {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  async getActiveModelId(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(ACTIVE_MODEL_KEY);
    } catch {
      return null;
    }
  }

  async setActiveModel(modelId: string): Promise<void> {
    await AsyncStorage.setItem(ACTIVE_MODEL_KEY, modelId);
  }

  async getModelsWithStatus(): Promise<ModelInfo[]> {
    await this.initialize();
    
    // Check for manually placed files and sync with downloaded list
    await this.syncManuallyPlacedModels();
    
    const downloadedIds = await this.getDownloadedModels();
    
    return AVAILABLE_MODELS.map((model) => ({
      ...model,
      isDownloaded: downloadedIds.includes(model.id),
      filePath: downloadedIds.includes(model.id) 
        ? `${MODELS_DIR}${model.id}.tflite` 
        : undefined,
    }));
  }

  private async syncManuallyPlacedModels(): Promise<void> {
    const downloaded = await this.getDownloadedModels();
    const activeModel = await this.getActiveModelId();
    let updated = false;

    for (const model of AVAILABLE_MODELS) {
      if (model.id === 'custom') continue;
      
      const filePath = `${MODELS_DIR}${model.id}.tflite`;
      const fileInfo = await FileSystem.getInfoAsync(filePath);
      
      if (fileInfo.exists && !downloaded.includes(model.id)) {
        console.log(`Found manually placed model: ${model.id}`);
        downloaded.push(model.id);
        updated = true;
      }
    }
    
    if (updated) {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(downloaded));
    }
    
    // Auto-select first downloaded model if none is active
    if (!activeModel && downloaded.length > 0) {
      console.log('Auto-selecting first downloaded model:', downloaded[0]);
      await this.setActiveModel(downloaded[0]);
    }
  }

  async getActiveModelPath(): Promise<string | null> {
    const activeId = await this.getActiveModelId();
    if (!activeId) return null;
    
    const filePath = `${MODELS_DIR}${activeId}.tflite`;
    const fileInfo = await FileSystem.getInfoAsync(filePath);
    
    return fileInfo.exists ? filePath : null;
  }

  async downloadModel(
    modelId: string,
    url: string,
    onProgress?: (progress: number) => void
  ): Promise<boolean> {
    await this.initialize();
    
    const filePath = `${MODELS_DIR}${modelId}.tflite`;
    
    console.log(`Downloading model ${modelId} from ${url}`);
    console.log(`Saving to: ${filePath}`);

    try {
      // Use downloadAsync (foreground) instead of createDownloadResumable (background task)
      // to avoid SSL certificate validation issues in iOS simulator
      console.log('Starting download...');
      onProgress?.(0.1);
      
      const result = await FileSystem.downloadAsync(url, filePath, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CBKODemo/1.0)',
        },
      });

      console.log('Download completed with status:', result.status);
      
      if (result.status !== 200) {
        console.error(`Download failed with status: ${result.status}`);
        return false;
      }

      onProgress?.(1);

      // Save to downloaded list
      const downloaded = await this.getDownloadedModels();
      if (!downloaded.includes(modelId)) {
        downloaded.push(modelId);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(downloaded));
      }
      
      console.log(`Model ${modelId} downloaded successfully`);
      console.log(`File size: ${await this.getModelFileSize(modelId)} bytes`);
      return true;
    } catch (error) {
      console.error(`Download error for ${modelId}:`, error);
      return false;
    }
  }

  async cancelDownload(): Promise<void> {
    // Note: fetch-based downloads can't be cancelled mid-stream
    // This is a limitation of the current approach
    console.log('Download cancellation not supported with fetch method');
  }

  async deleteModel(modelId: string): Promise<boolean> {
    const filePath = `${MODELS_DIR}${modelId}.tflite`;
    
    try {
      const fileInfo = await FileSystem.getInfoAsync(filePath);
      if (fileInfo.exists) {
        await FileSystem.deleteAsync(filePath);
      }
      
      // Remove from downloaded list
      const downloaded = await this.getDownloadedModels();
      const updated = downloaded.filter((id) => id !== modelId);
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      
      // Clear active model if it was this one
      const activeId = await this.getActiveModelId();
      if (activeId === modelId) {
        await AsyncStorage.removeItem(ACTIVE_MODEL_KEY);
      }
      
      console.log(`Model ${modelId} deleted`);
      return true;
    } catch (error) {
      console.error(`Delete error for ${modelId}:`, error);
      return false;
    }
  }

  async getModelFileSize(modelId: string): Promise<number | null> {
    const filePath = `${MODELS_DIR}${modelId}.tflite`;
    try {
      const fileInfo = await FileSystem.getInfoAsync(filePath, { size: true });
      return fileInfo.exists ? (fileInfo as any).size : null;
    } catch {
      return null;
    }
  }

  formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
}

export const modelManager = new ModelManagerService();
