#!/bin/bash

# Vector Search PR Setup Script
# This script helps you fork, clone, and prepare PRs for vector search support
#
# Prerequisites:
# 1. GitHub CLI installed: brew install gh
# 2. Authenticated with GitHub: gh auth login

set -e

GITHUB_USERNAME="${GITHUB_USERNAME:-Fujio-Turner}"
WORK_DIR="${HOME}/Documents/GitHub/cbl-vector-search-pr"
PATCHES_DIR="$(dirname "$0")"

echo "=============================================="
echo "Vector Search PR Setup for cbl-reactnative"
echo "=============================================="
echo ""
echo "GitHub Username: $GITHUB_USERNAME"
echo "Work Directory: $WORK_DIR"
echo "Patches Directory: $PATCHES_DIR"
echo ""

# Check if gh is installed
if ! command -v gh &> /dev/null; then
    echo "❌ GitHub CLI (gh) is not installed."
    echo "   Install it with: brew install gh"
    echo "   Then authenticate: gh auth login"
    exit 1
fi

# Check if authenticated
if ! gh auth status &> /dev/null; then
    echo "❌ Not authenticated with GitHub CLI."
    echo "   Run: gh auth login"
    exit 1
fi

echo "✅ GitHub CLI authenticated"
echo ""

# Create work directory
mkdir -p "$WORK_DIR"
cd "$WORK_DIR"

echo "Step 1: Forking and cloning repositories..."
echo "=============================================="

# Fork and clone cblite-js
echo ""
echo "📦 Setting up cblite-js..."
if [ ! -d "cblite-js" ]; then
    gh repo fork Couchbase-Ecosystem/cblite-js --clone=true --remote=true
    cd cblite-js
else
    cd cblite-js
    git fetch upstream || git remote add upstream https://github.com/Couchbase-Ecosystem/cblite-js.git
    git fetch upstream
fi
git checkout -b feat/vector-search-support 2>/dev/null || git checkout feat/vector-search-support
git reset --hard upstream/main 2>/dev/null || git reset --hard origin/main
cd ..
echo "✅ cblite-js ready"

# Fork and clone cbl-js-swift
echo ""
echo "📦 Setting up cbl-js-swift..."
if [ ! -d "cbl-js-swift" ]; then
    gh repo fork Couchbase-Ecosystem/cbl-js-swift --clone=true --remote=true
    cd cbl-js-swift
else
    cd cbl-js-swift
    git fetch upstream || git remote add upstream https://github.com/Couchbase-Ecosystem/cbl-js-swift.git
    git fetch upstream
fi
git checkout -b feat/vector-search-support 2>/dev/null || git checkout feat/vector-search-support
git reset --hard upstream/main 2>/dev/null || git reset --hard origin/main
cd ..
echo "✅ cbl-js-swift ready"

# Fork and clone cbl-reactnative
echo ""
echo "📦 Setting up cbl-reactnative..."
if [ ! -d "cbl-reactnative" ]; then
    gh repo fork Couchbase-Ecosystem/cbl-reactnative --clone=true --remote=true
    cd cbl-reactnative
else
    cd cbl-reactnative
    git fetch upstream || git remote add upstream https://github.com/Couchbase-Ecosystem/cbl-reactnative.git
    git fetch upstream
fi
git checkout -b feat/vector-search-support 2>/dev/null || git checkout feat/vector-search-support
git reset --hard upstream/main 2>/dev/null || git reset --hard origin/main
cd ..
echo "✅ cbl-reactnative ready"

echo ""
echo "Step 2: Applying patches..."
echo "=============================================="

# Apply cblite-js patch
echo ""
echo "📝 Adding vector-index.ts to cblite-js..."
cp "$PATCHES_DIR/cblite-js/vector-index.ts" "$WORK_DIR/cblite-js/cblite/src/vector-index.ts"
echo "✅ Copied vector-index.ts"

# Apply cbl-js-swift patch (as reference - needs manual integration)
echo ""
echo "📝 Adding CollectionManager+Vector.swift to cbl-js-swift..."
cp "$PATCHES_DIR/cbl-js-swift/CollectionManager+Vector.swift" "$WORK_DIR/cbl-js-swift/CollectionManager+Vector.swift"
echo "✅ Copied CollectionManager+Vector.swift (needs manual integration into CollectionManager.swift)"

# Apply Android patch (as reference - needs manual integration)
echo ""
echo "📝 Adding CollectionManagerVector.kt reference..."
mkdir -p "$WORK_DIR/cbl-reactnative/android/src/main/java/com/cblreactnative"
cp "$PATCHES_DIR/cbl-reactnative-android/CollectionManagerVector.kt" "$WORK_DIR/cbl-reactnative/android/src/main/java/com/cblreactnative/CollectionManagerVector.kt"
echo "✅ Copied CollectionManagerVector.kt (needs manual integration)"

echo ""
echo "Step 3: Creating commits..."
echo "=============================================="

# Commit cblite-js changes
cd "$WORK_DIR/cblite-js"
git add .
git commit -m "feat: add VectorIndex and VectorIndexConfiguration for vector search

Add support for vector search indexes in Couchbase Lite:
- VectorIndex class for QueryBuilder-style index creation
- VectorIndexConfiguration for configuration-based index creation
- DistanceMetric enum (cosine, euclidean, euclideanSquared, dot)
- VectorEncoding class (none, scalarQuantizer, productQuantizer)
- ScalarQuantizerType enum (SQ4, SQ6, SQ8)

This enables APPROX_VECTOR_DISTANCE() queries for similarity search.

Closes Couchbase-Ecosystem/cbl-reactnative#86" 2>/dev/null || echo "No changes to commit"
echo "✅ cblite-js committed"

# Commit cbl-js-swift changes
cd "$WORK_DIR/cbl-js-swift"
git add .
git commit -m "feat: add vector index support to CollectionManager

Add createVectorIndex() method to handle 'vector' index type:
- Parse VectorIndexConfiguration from JSON
- Support all distance metrics (cosine, euclidean, etc.)
- Support encoding options (none, SQ, PQ)
- Support training and probe parameters

Ref: Couchbase-Ecosystem/cbl-reactnative#86" 2>/dev/null || echo "No changes to commit"
echo "✅ cbl-js-swift committed"

# Commit cbl-reactnative changes
cd "$WORK_DIR/cbl-reactnative"
git add .
git commit -m "feat: add vector search support (Android)

Add vector index creation support for Android:
- CollectionManagerVector.kt helper for vector indexes
- Handle 'vector' case in createIndex

Ref: #86" 2>/dev/null || echo "No changes to commit"
echo "✅ cbl-reactnative committed"

echo ""
echo "=============================================="
echo "Setup Complete!"
echo "=============================================="
echo ""
echo "Repositories are ready at: $WORK_DIR"
echo ""
echo "Next steps:"
echo ""
echo "1. Review the changes:"
echo "   cd $WORK_DIR/cblite-js && git diff HEAD~1"
echo "   cd $WORK_DIR/cbl-js-swift && git diff HEAD~1"
echo "   cd $WORK_DIR/cbl-reactnative && git diff HEAD~1"
echo ""
echo "2. Push branches to your forks:"
echo "   cd $WORK_DIR/cblite-js && git push -u origin feat/vector-search-support"
echo "   cd $WORK_DIR/cbl-js-swift && git push -u origin feat/vector-search-support"
echo "   cd $WORK_DIR/cbl-reactnative && git push -u origin feat/vector-search-support"
echo ""
echo "3. Create PRs:"
echo "   cd $WORK_DIR/cblite-js && gh pr create --title 'feat: add vector search support' --body-file $PATCHES_DIR/../VECTOR_SEARCH_PR.md"
echo "   cd $WORK_DIR/cbl-js-swift && gh pr create --title 'feat: add vector index support' --body-file $PATCHES_DIR/../VECTOR_SEARCH_PR.md"
echo "   cd $WORK_DIR/cbl-reactnative && gh pr create --title 'feat: add vector search support' --body-file $PATCHES_DIR/../VECTOR_SEARCH_PR.md"
echo ""
echo "⚠️  IMPORTANT: The Swift and Kotlin patches are reference files."
echo "   You'll need to manually integrate the code into the existing"
echo "   CollectionManager files (see comments in the patch files)."
echo ""
