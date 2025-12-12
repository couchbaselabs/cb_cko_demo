import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { DatabaseService } from '../services/database.service';

interface DatabaseContextType {
  databaseService: DatabaseService;
  isInitialized: boolean;
}

const DatabaseContext = createContext<DatabaseContextType | undefined>(undefined);

interface DatabaseProviderProps {
  children: React.ReactNode;
}

export const DatabaseProvider: React.FC<DatabaseProviderProps> = ({ children }) => {
  const [databaseService] = useState<DatabaseService>(() => new DatabaseService());
  const [isInitialized, setIsInitialized] = useState(false);

  useEffect(() => {
    const initializeDatabase = async () => {
      try {
        await databaseService.initializeDatabase();
        setIsInitialized(true);
      } catch (error) {
        console.error('Failed to initialize database:', error);
      }
    };

    initializeDatabase();

    return () => {
      databaseService.closeDatabase().catch(console.error);
    };
  }, [databaseService]);

  const contextValue = useMemo(
    () => ({ databaseService, isInitialized }),
    [databaseService, isInitialized]
  );

  return (
    <DatabaseContext.Provider value={contextValue}>
      {children}
    </DatabaseContext.Provider>
  );
};

export const useDatabase = (): DatabaseContextType => {
  const context = useContext(DatabaseContext);
  if (context === undefined) {
    throw new Error('useDatabase must be used within a DatabaseProvider');
  }
  return context;
};
