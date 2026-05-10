const getCredentials = () => {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'Missing E2E_USER_EMAIL or E2E_USER_PASSWORD environment variables.'
    );
  }

  return { email, password };
};

const getExpoUrl = () => {
  const expoUrl = process.env.E2E_EXPO_URL || 'http://localhost:8081';
  const hashIndex = expoUrl.indexOf('#');
  const baseUrl = hashIndex === -1 ? expoUrl : expoUrl.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : expoUrl.slice(hashIndex);

  if (baseUrl.includes('disableOnboarding=')) {
    return expoUrl;
  }

  const separator = baseUrl.includes('?') ? '&' : '?';

  return `${baseUrl}${separator}disableOnboarding=1${hash}`;
};

const LOGIN_SCROLL_VIEW_ID = 'login-scroll-view';

const isAndroid = () =>
  typeof device.getPlatform === 'function' && device.getPlatform() === 'android';

const waitUntilVisible = async (target) => {
  try {
    await waitFor(target).toBeVisible().withTimeout(3000);
  } catch (_error) {
    await waitFor(target)
      .toBeVisible()
      .whileElement(by.id(LOGIN_SCROLL_VIEW_ID))
      .scroll(160, 'down')
      .withTimeout(15000);
  }
};

const resolveVisibleElement = async (candidates, existenceTimeout = 1000) => {
  let lastError;

  for (const candidate of candidates) {
    try {
      await waitFor(candidate).toExist().withTimeout(existenceTimeout);
      await waitUntilVisible(candidate);
      return candidate;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
};

const resolveLoginInput = (testId, androidIndex, existenceTimeout) => {
  const candidates = [element(by.id(testId))];

  if (isAndroid()) {
    candidates.push(element(by.type('android.widget.EditText')).atIndex(androidIndex));
  }

  return resolveVisibleElement(candidates, existenceTimeout);
};

const resolveLoginSubmitButton = (existenceTimeout) => {
  const candidates = [element(by.id('login-submit-button'))];

  if (isAndroid()) {
    candidates.push(element(by.text('Sign In')));
  }

  return resolveVisibleElement(candidates, existenceTimeout);
};

const openAppFromDevLauncher = async () => {
  if (!isAndroid()) {
    return false;
  }

  const launcherEntry = element(by.text(getExpoUrl()));

  try {
    await waitFor(launcherEntry).toBeVisible().withTimeout(2000);
    await launcherEntry.tap();
    return true;
  } catch (_error) {
    try {
      await waitFor(element(by.text('Go To Home'))).toBeVisible().withTimeout(1000);
      await element(by.text('Go To Home')).tap();
      await waitFor(launcherEntry).toBeVisible().withTimeout(3000);
      await launcherEntry.tap();
      return true;
    } catch (_innerError) {
      return false;
    }
  }
};

const dismissDevMenuIfPresent = async () => {
  if (!isAndroid()) {
    return;
  }

  const continueButton = element(by.text('Continue'));

  try {
    await waitFor(continueButton).toBeVisible().withTimeout(1000);
    await continueButton.tap();
    await waitFor(continueButton).not.toExist().withTimeout(3000);
  } catch (_error) {
    // The dev menu intro sheet is not always shown.
  }
};

const resolveLoginForm = async () => {
  const existenceTimeout = 8000;

  await dismissDevMenuIfPresent();

  const emailInput = await resolveLoginInput('login-email-input', 0, existenceTimeout);
  const passwordInput = await resolveLoginInput('login-password-input', 1, existenceTimeout);
  const submitButton = await resolveLoginSubmitButton(existenceTimeout);

  await dismissDevMenuIfPresent();

  return {
    emailInput,
    passwordInput,
    submitButton,
  };
};

const launchApp = async () => {
  await device.launchApp({
    newInstance: true,
    delete: true,
    launchArgs: {
      detoxExpoUrl: getExpoUrl(),
    },
  });
};

const waitForLoginForm = async () => {
  try {
    return await resolveLoginForm();
  } catch (error) {
    const openedFromLauncher = await openAppFromDevLauncher();

    if (!openedFromLauncher) {
      throw error;
    }

    return resolveLoginForm();
  }
};

const login = async () => {
  const { email, password } = getCredentials();

  const { emailInput, passwordInput, submitButton } = await waitForLoginForm();
  await emailInput.replaceText(email);
  await passwordInput.replaceText(password);
  await submitButton.tap();

  await waitFor(element(by.id('feed-screen')))
    .toBeVisible()
    .withTimeout(60000);
};

module.exports = {
  launchApp,
  getCredentials,
  waitForLoginForm,
  login,
};
