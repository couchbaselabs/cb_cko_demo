#!/usr/bin/env python3
"""
Convert MobileCLIP-S1 TorchScript model to TFLite format.

This script converts the exact model used by the backend (mobileclip_s1_cpu.pt)
to TFLite format with matching preprocessing requirements:
- Input: 224x224 (NOT 256x256)
- No normalization (just /255)
- CHW format for PyTorch, then converted to HWC for TFLite

Usage:
    pip install torch torchvision onnx onnx-tf tensorflow tf2onnx
    python convert_mobileclip_to_tflite.py

The script will:
1. Load the TorchScript model
2. Export to ONNX format
3. Convert ONNX to TFLite
"""

import os
import sys

def check_dependencies():
    """Check if required packages are installed."""
    required = ['torch', 'onnx', 'tensorflow']
    missing = []
    for pkg in required:
        try:
            __import__(pkg)
        except ImportError:
            missing.append(pkg)
    
    if missing:
        print(f"Missing packages: {', '.join(missing)}")
        print("Install with: pip install torch onnx tensorflow tf2onnx onnx-tf")
        sys.exit(1)

def convert_torchscript_to_onnx(pt_path, onnx_path):
    """Convert TorchScript model to ONNX format."""
    import torch
    
    print(f"Loading TorchScript model from: {pt_path}")
    model = torch.jit.load(pt_path, map_location='cpu')
    model.eval()
    
    # Create dummy input matching the expected input shape
    # MobileCLIP-S1 expects [batch, channels, height, width] = [1, 3, 224, 224]
    dummy_input = torch.randn(1, 3, 224, 224)
    
    print(f"Exporting to ONNX: {onnx_path}")
    
    # Export using trace if the model has encode_image method
    try:
        # For models with encode_image method
        torch.onnx.export(
            model,
            dummy_input,
            onnx_path,
            input_names=['image'],
            output_names=['embedding'],
            dynamic_axes={
                'image': {0: 'batch'},
                'embedding': {0: 'batch'}
            },
            opset_version=14,
            do_constant_folding=True,
        )
    except Exception as e:
        print(f"Direct export failed: {e}")
        print("Trying trace-based export...")
        
        # Trace the encode_image function
        traced = torch.jit.trace(model.encode_image, dummy_input)
        torch.onnx.export(
            traced,
            dummy_input,
            onnx_path,
            input_names=['image'],
            output_names=['embedding'],
            opset_version=14,
        )
    
    print(f"ONNX model saved to: {onnx_path}")

def convert_onnx_to_tflite(onnx_path, tflite_path):
    """Convert ONNX model to TFLite format."""
    import subprocess
    
    print(f"Converting ONNX to TFLite: {tflite_path}")
    
    # Use onnx-tf to convert ONNX to TensorFlow SavedModel
    saved_model_dir = onnx_path.replace('.onnx', '_saved_model')
    
    # Method 1: Using onnx-tf
    try:
        import onnx
        from onnx_tf.backend import prepare
        
        onnx_model = onnx.load(onnx_path)
        tf_rep = prepare(onnx_model)
        tf_rep.export_graph(saved_model_dir)
        print(f"SavedModel exported to: {saved_model_dir}")
    except ImportError:
        print("onnx-tf not available, trying tf2onnx...")
        # Method 2: Use command line tf2onnx
        subprocess.run([
            'python', '-m', 'tf2onnx.convert',
            '--onnx', onnx_path,
            '--output', saved_model_dir,
            '--opset', '14'
        ], check=True)
    
    # Convert SavedModel to TFLite
    import tensorflow as tf
    
    converter = tf.lite.TFLiteConverter.from_saved_model(saved_model_dir)
    converter.target_spec.supported_ops = [
        tf.lite.OpsSet.TFLITE_BUILTINS,
        tf.lite.OpsSet.SELECT_TF_OPS
    ]
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    
    tflite_model = converter.convert()
    
    with open(tflite_path, 'wb') as f:
        f.write(tflite_model)
    
    print(f"TFLite model saved to: {tflite_path}")
    print(f"Model size: {os.path.getsize(tflite_path) / 1024 / 1024:.2f} MB")

def main():
    check_dependencies()
    
    # Paths
    script_dir = os.path.dirname(os.path.abspath(__file__))
    
    # Look for the TorchScript model
    pt_candidates = [
        os.path.join(script_dir, 'mobileclip_s1_cpu.pt'),
        os.path.join(script_dir, 'ml-mobileclip-main', 'checkpoints', 'mobileclip_s1.pt'),
        os.path.expanduser('~/mobileclip_s1_cpu.pt'),
    ]
    
    pt_path = None
    for candidate in pt_candidates:
        if os.path.exists(candidate):
            pt_path = candidate
            break
    
    if pt_path is None:
        print("Error: Could not find mobileclip_s1_cpu.pt")
        print("Please download the model from the backend or use:")
        print("  source ml-mobileclip-main/get_pretrained_models.sh")
        print("\nOr place mobileclip_s1_cpu.pt in this directory.")
        sys.exit(1)
    
    onnx_path = os.path.join(script_dir, 'mobileclip_s1.onnx')
    tflite_path = os.path.join(script_dir, 'mobileclip_s1_224.tflite')
    
    # Convert
    convert_torchscript_to_onnx(pt_path, onnx_path)
    convert_onnx_to_tflite(onnx_path, tflite_path)
    
    print("\n" + "="*60)
    print("CONVERSION COMPLETE!")
    print("="*60)
    print(f"\nTFLite model: {tflite_path}")
    print("\nThis model expects:")
    print("  - Input shape: [1, 3, 224, 224] (CHW format)")
    print("  - Input range: [0, 1] (just divide by 255)")
    print("  - NO ImageNet normalization")
    print("\nCopy this file to the iOS simulator and update MODEL_INPUT_SIZE to 224.")

if __name__ == '__main__':
    main()
