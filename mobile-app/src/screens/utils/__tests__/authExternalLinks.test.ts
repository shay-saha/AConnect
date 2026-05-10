import { getManualSignupUrl, getPasswordRecoveryUrl } from "../authExternalLinks";

describe("authExternalLinks", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.EXPO_PUBLIC_MANUAL_SIGNUP_URL;
    delete process.env.EXPO_PUBLIC_STARTER_PUBLIC_URL;
    delete process.env.EXPO_PUBLIC_PASSWORD_RECOVERY_URL;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("uses the explicit manual signup URL when configured", () => {
    process.env.EXPO_PUBLIC_MANUAL_SIGNUP_URL = "https://starter.example/manual-signup";

    expect(getManualSignupUrl()).toBe("https://starter.example/manual-signup");
    expect(getPasswordRecoveryUrl()).toBe("https://starter.example/account/recover");
  });

  it("falls back to the starter base URL", () => {
    process.env.EXPO_PUBLIC_STARTER_PUBLIC_URL = "https://starter.example/";

    expect(getManualSignupUrl()).toBe("https://starter.example/manual-signup");
    expect(getPasswordRecoveryUrl()).toBe("https://starter.example/account/recover");
  });

  it("uses the explicit password recovery URL when configured", () => {
    process.env.EXPO_PUBLIC_MANUAL_SIGNUP_URL = "https://starter.example/manual-signup";
    process.env.EXPO_PUBLIC_PASSWORD_RECOVERY_URL = "https://auth.example/recover";

    expect(getPasswordRecoveryUrl()).toBe("https://auth.example/recover");
  });
});
