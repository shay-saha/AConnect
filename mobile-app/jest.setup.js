// Jest setup file
// Add any global test setup here

// Set up test timeout
jest.setTimeout(10000);

// React 19 act() integration flag for non-DOM test environments.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
