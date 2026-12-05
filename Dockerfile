FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
# Thư mục dữ liệu thuộc user thường, bot không chạy bằng quyền root.
RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
  CMD node -e "if (process.env.DASHBOARD === 'off') process.exit(0); fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/auth').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "src/index.js"]
