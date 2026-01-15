import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useDatabase } from '../providers/DatabaseProvider';

export default function HomeScreen() {
  const router = useRouter();
  const { databaseService, isInitialized } = useDatabase();
  const [productsCount, setProductsCount] = useState<number>(0);
  const [vectorsCount, setVectorsCount] = useState<number>(0);
  const [myItemsCount, setMyItemsCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchCounts = useCallback(async () => {
    if (!isInitialized) return;

    setIsLoading(true);
    try {
      const products = await databaseService.getProductsCount();
      const vectors = await databaseService.getVectorsCount();
      const myItems = await databaseService.getMyItemsCount();
      setProductsCount(products);
      setVectorsCount(vectors);
      setMyItemsCount(myItems);
    } catch (error) {
      console.error('Error fetching counts:', error);
    } finally {
      setIsLoading(false);
    }
  }, [databaseService, isInitialized]);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts]);

  if (!isInitialized) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#ea2328" />
        <Text style={styles.loadingText}>Initializing Database...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.scrollView} contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Part Finder</Text>
        <Text style={styles.subtitle}>CKO Demo App</Text>
        <Text style={styles.tagline}>Snap a photo. Find your part.</Text>
      </View>

      <View style={styles.cardsContainer}>
        <TouchableOpacity 
          style={styles.card} 
          onPress={() => router.push('/products')}
        >
          <Text style={styles.cardTitle}>Products</Text>
          {isLoading ? (
            <ActivityIndicator size="small" color="#ea2328" />
          ) : (
            <Text style={styles.cardCount}>{productsCount}</Text>
          )}
          <Text style={styles.cardSubtitle}>catalog.products</Text>
          <Text style={styles.cardTap}>Tap to view →</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.card} 
          onPress={() => router.push('/vectors')}
        >
          <Text style={styles.cardTitle}>Vectors</Text>
          {isLoading ? (
            <ActivityIndicator size="small" color="#ea2328" />
          ) : (
            <Text style={styles.cardCount}>{vectorsCount}</Text>
          )}
          <Text style={styles.cardSubtitle}>catalog.vectors</Text>
          <Text style={styles.cardTap}>Tap to view →</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.actionsContainer}>
        <TouchableOpacity 
          style={styles.actionCard} 
          onPress={() => router.push('/myitems')}
        >
          <Text style={styles.actionIcon}>📸</Text>
          <View style={styles.actionContent}>
            <Text style={styles.actionTitle}>My Items</Text>
            <Text style={styles.actionSubtitle}>{myItemsCount} items with images</Text>
          </View>
          <Text style={styles.actionArrow}>→</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard} 
          onPress={() => router.push('/settings')}
        >
          <Text style={styles.actionIcon}>⚙️</Text>
          <View style={styles.actionContent}>
            <Text style={styles.actionTitle}>Settings</Text>
            <Text style={styles.actionSubtitle}>Sync Gateway, Database Config</Text>
          </View>
          <Text style={styles.actionArrow}>→</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard} 
          onPress={() => router.push('/search')}
        >
          <Text style={styles.actionIcon}>🔍</Text>
          <View style={styles.actionContent}>
            <Text style={styles.actionTitle}>Visual Search</Text>
            <Text style={styles.actionSubtitle}>Find parts by photo</Text>
          </View>
          <Text style={styles.actionArrow}>→</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.refreshButton} onPress={fetchCounts}>
        <Text style={styles.buttonText}>Refresh Counts</Text>
      </TouchableOpacity>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Database: db | Scope: catalog</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  container: {
    padding: 20,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#ea2328',
  },
  subtitle: {
    fontSize: 18,
    color: '#666',
    marginTop: 4,
  },
  tagline: {
    fontSize: 14,
    color: '#999',
    marginTop: 8,
    fontStyle: 'italic',
  },
  cardsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  card: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    marginHorizontal: 5,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
    marginBottom: 8,
  },
  cardCount: {
    fontSize: 42,
    fontWeight: 'bold',
    color: '#ea2328',
  },
  cardSubtitle: {
    fontSize: 11,
    color: '#999',
    marginTop: 8,
    fontFamily: 'monospace',
  },
  cardTap: {
    fontSize: 11,
    color: '#ea2328',
    marginTop: 8,
    fontWeight: '500',
  },
  actionsContainer: {
    marginBottom: 16,
  },
  actionCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  actionCardDisabled: {
    opacity: 0.5,
  },
  actionIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  actionContent: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  actionSubtitle: {
    fontSize: 12,
    color: '#999',
    marginTop: 2,
  },
  actionArrow: {
    fontSize: 18,
    color: '#ccc',
  },
  refreshButton: {
    backgroundColor: '#666',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginBottom: 16,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  footer: {
    alignItems: 'center',
    paddingTop: 8,
  },
  footerText: {
    fontSize: 12,
    color: '#999',
  },
});
