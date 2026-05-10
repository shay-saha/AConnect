const { launchApp, login, waitForLoginForm } = require('./helpers');

describe('Auth flows', () => {
  beforeEach(async () => {
    await launchApp();
  });

  it('logs in successfully', async () => {
    await login();
    await expect(element(by.id('feed-screen'))).toBeVisible();
  });

  it('logs out successfully', async () => {
    await login();

    await element(by.id('profile-menu-button')).tap();
    await element(by.id('profile-signout-button')).tap();

    const confirmSignOut = element(
      by.text('Sign Out').and(by.type('android.widget.Button'))
    );

    await waitFor(confirmSignOut)
      .toBeVisible()
      .withTimeout(10000);

    await confirmSignOut.tap();

    await waitForLoginForm();
  });
});
