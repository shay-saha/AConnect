module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  watchman: false,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  collectCoverageFrom: [
    'services/**/*.{ts,tsx}',
    'hooks/**/*.{ts,tsx}',
    'lib/**/*.{ts,tsx}',
    'utils/**/*.{ts,tsx}',
    'src/lib/**/*.{ts,tsx}',
    'src/screens/utils/**/*.{ts,tsx}',
    'src/components/utils/**/*.{ts,tsx}',
    '!**/__tests__/**',
    '!**/*.d.ts',
  ],
  testMatch: ['**/__tests__/**/*.test.{ts,tsx}'],
  moduleNameMapper: {
    '^./lib/db$': '<rootDir>/__mocks__/db.ts',
    '^../lib/db$': '<rootDir>/__mocks__/db.ts',
    '^../../lib/db$': '<rootDir>/__mocks__/db.ts',
    '^./utils/fileSystem$': '<rootDir>/__mocks__/fileSystem.ts',
    '^../utils/fileSystem$': '<rootDir>/__mocks__/fileSystem.ts',
    '^../../utils/fileSystem$': '<rootDir>/__mocks__/fileSystem.ts',
    '^expo-file-system(/legacy)?$': '<rootDir>/__mocks__/expo-file-system.ts',
  },
  transform: {
    '^.+\\.(ts|tsx)$': [
      'ts-jest',
      {
        tsconfig: {
          jsx: 'react-jsx',
        },
      },
    ],
  },
};
