#!/bin/sh
set -e

# Start Node.js signaling server in background
echo "Starting BeamDrop signaling server on port 3001..."
node /app/apps/signaling/dist/index.js &

# Start Nginx in foreground
echo "Starting Nginx on port 80..."
exec nginx -g "daemon off;"
