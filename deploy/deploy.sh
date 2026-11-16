#!/usr/bin/env bash
# Publie le jeu sur minipc : envoie les fichiers, construit l'image, la pousse dans le registre local
# (localhost:5000) et applique deploy/k8s.yaml. Usage : deploy/deploy.sh   (depuis n'importe où)
set -euo pipefail
cd "$(dirname "$0")/.."

HOST=minipc
TAG="$(date +%Y%m%d-%H%M%S)"

tar czf - index.html main.js world.js audio.js lutherie.js partition.js shaders.js tableaux.js decors.js deploy \
  | ssh "$HOST" 'rm -rf ~/songe-build && mkdir ~/songe-build && tar xzf - -C ~/songe-build'

ssh "$HOST" "set -e; export KUBECONFIG=~/.kube/config; cd ~/songe-build
  docker build -q -f deploy/Dockerfile -t localhost:5000/songe:$TAG .
  docker push -q localhost:5000/songe:$TAG
  sed 's/IMAGE_TAG/$TAG/' deploy/k8s.yaml | kubectl apply -f -
  kubectl -n site rollout status deploy/songe --timeout=120s"

echo "Publié : https://songe.fabienjegu.fr/ (version $TAG)"
