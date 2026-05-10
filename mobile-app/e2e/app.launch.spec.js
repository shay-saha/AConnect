const { launchApp, waitForLoginForm } = require('./helpers');

describe('App launch', () => {
  beforeAll(async () => {
    await launchApp();
  });

  it('shows the login screen', async () => {
    await waitForLoginForm();
  });
});
