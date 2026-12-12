#!/bin/bash
cd "$(dirname "$0")"
echo "Launching Oliver's Nursery + Living Room Immersive 2D/3D Studio..."
python3 scripts/serve.py --port 8787 --open
