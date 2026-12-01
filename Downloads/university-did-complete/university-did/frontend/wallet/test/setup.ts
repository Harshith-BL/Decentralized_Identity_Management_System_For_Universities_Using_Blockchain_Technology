// The backend modules we import for cross-checks read their config from env at load time.
process.env.JWT_SECRET = "test-secret-test-secret-123456";
process.env.UNIVERSITY_PRIVATE_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
