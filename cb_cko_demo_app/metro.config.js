const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Enable symlinks for local packages
config.resolver.unstable_enableSymlinks = true;

// Add tflite as a supported asset extension for react-native-fast-tflite
config.resolver.assetExts.push('tflite');

// Watch the local cbl-reactnative package
const cblReactNativePath = path.resolve(__dirname, '../../cbl-reactnative');
config.watchFolders = [cblReactNativePath];

// Make sure node_modules inside the linked package are resolved from there
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, 'node_modules'),
  path.resolve(cblReactNativePath, 'node_modules'),
];

module.exports = config;
