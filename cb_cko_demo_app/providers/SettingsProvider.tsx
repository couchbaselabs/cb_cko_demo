import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEYS = {
  USE_BACKUP_API: '@use_backup_api',
};

interface SettingsContextType {
  useBackupAPI: boolean;
  setUseBackupAPI: (value: boolean) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [useBackupAPI, setUseBackupAPIState] = useState<boolean>(true);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      const saved = await AsyncStorage.getItem(STORAGE_KEYS.USE_BACKUP_API);
      if (saved !== null) {
        setUseBackupAPIState(saved === 'true');
      }
    } catch (error) {
      console.error('Error loading backup API setting:', error);
    }
  };

  const setUseBackupAPI = async (value: boolean) => {
    setUseBackupAPIState(value);
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.USE_BACKUP_API, value.toString());
    } catch (error) {
      console.error('Error saving backup API setting:', error);
    }
  };

  return (
    <SettingsContext.Provider value={{ useBackupAPI, setUseBackupAPI }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}
