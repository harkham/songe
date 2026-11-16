# Image de l'Atelier Onirique : nginx + les fichiers du jeu, à la racine. Contexte de build : la racine du dépôt.
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html main.js world.js audio.js lutherie.js partition.js shaders.js tableaux.js decors.js /usr/share/nginx/html/
