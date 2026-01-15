import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { DatabaseProvider } from '../providers/DatabaseProvider';
import { SettingsProvider } from '../providers/SettingsProvider';

export default function RootLayout() {
  return (
    <SettingsProvider>
      <DatabaseProvider>
        <StatusBar style="light" />
        <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#ea2328' },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: 'bold' },
        }}
      >
        <Stack.Screen 
          name="index" 
          options={{ title: 'Part Finder' }} 
        />
        <Stack.Screen 
          name="products" 
          options={{ title: 'Products' }} 
        />
        <Stack.Screen 
          name="vectors" 
          options={{ title: 'Vectors' }} 
        />
        <Stack.Screen 
          name="settings" 
          options={{ title: 'Settings' }} 
        />
        <Stack.Screen 
          name="myitems" 
          options={{ title: 'My Items' }} 
        />
        <Stack.Screen 
          name="search" 
          options={{ title: 'Visual Search' }} 
        />
      </Stack>
      </DatabaseProvider>
    </SettingsProvider>
  );
}
