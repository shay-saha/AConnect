import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { AuthProvider, useAuth } from '../AuthContext';
import { PASSWORD_REQUIREMENTS_MESSAGE } from '../../screens/utils/signupValidation';

const mockAccountGet = jest.fn();
const mockCreateEmailToken = jest.fn();
const mockCreateEmailPasswordSession = jest.fn();
const mockCreateAccount = jest.fn();
const mockDeleteSession = jest.fn();
const mockDbGetDocument = jest.fn();
const mockDbListDocuments = jest.fn();
const mockDbCreateDocument = jest.fn();
const mockFunctionsCreateExecution = jest.fn();
const mockTeamsListMemberships = jest.fn();
const mockClearVault = jest.fn();

jest.mock('../appwrite', () => ({
  ADMIN_TEAM_ID: 'admins-team',
  account: {
    get: (...args: any[]) => mockAccountGet(...args),
    createEmailToken: (...args: any[]) => mockCreateEmailToken(...args),
    createEmailPasswordSession: (...args: any[]) => mockCreateEmailPasswordSession(...args),
    create: (...args: any[]) => mockCreateAccount(...args),
    deleteSession: (...args: any[]) => mockDeleteSession(...args),
  },
  databases: {
    getDocument: (...args: any[]) => mockDbGetDocument(...args),
    listDocuments: (...args: any[]) => mockDbListDocuments(...args),
    createDocument: (...args: any[]) => mockDbCreateDocument(...args),
  },
  functions: {
    createExecution: (...args: any[]) => mockFunctionsCreateExecution(...args),
  },
  teams: {
    listMemberships: (...args: any[]) => mockTeamsListMemberships(...args),
  },
  DATABASE_ID: 'db_1',
  COMMUNITIES_COLLECTION_ID: 'communities',
  PROFILES_COLLECTION_ID: 'profiles',
  MEMBERSHIPS_COLLECTION_ID: 'memberships',
  COMPLETE_SIGNUP_FUNCTION_ID: 'complete_signup',
}));

jest.mock('../../lib/db', () => ({
  clearVault: (...args: any[]) => mockClearVault(...args),
}));

jest.mock('react-native-appwrite', () => ({
  ID: {
    unique: () => 'generated-id',
  },
  Query: {
    equal: (field: string, value: any) => ({ method: 'equal', field, value }),
    limit: (value: number) => ({ method: 'limit', value }),
  },
  Models: {},
}));

type AuthSnapshot = ReturnType<typeof useAuth>;

/**
 * Flush pending React work until the requested auth condition becomes true.
 */
const waitForCondition = async (condition: () => boolean, timeoutMs = 2000): Promise<void> => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (condition()) return;
    await act(async () => {
      await Promise.resolve();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Timed out waiting for condition');
};

describe('AuthContext', () => {
  let latest: AuthSnapshot | null = null;

  /**
   * Capture the latest auth context value for assertions.
   */
  const Probe = () => {
    latest = useAuth();
    return null;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    latest = null;
    mockClearVault.mockResolvedValue(undefined);
    mockTeamsListMemberships.mockResolvedValue({ memberships: [] });
    mockDbListDocuments.mockImplementation(async (_dbId: string, collectionId: string) => {
      if (collectionId === 'memberships') {
        return { documents: [] };
      }
      return { documents: [] };
    });
  });

  it('handles missing session on mount and finishes loading', async () => {
    mockAccountGet.mockRejectedValue(new Error('No session'));

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    expect(latest?.user).toBeNull();
    expect(latest?.profile).toBeNull();
    expect(latest?.membership).toBeNull();

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('login self-heals missing profile by creating one with user id', async () => {
    const currentUser = { $id: 'user_123', name: 'Alice' };
    const createdProfile = { $id: 'user_123', displayName: 'Alice', bio: 'New member' };

    mockAccountGet
      .mockRejectedValueOnce(new Error('No active session'))
      .mockResolvedValueOnce(currentUser);
    mockCreateEmailPasswordSession.mockResolvedValue(undefined);
    mockDbGetDocument.mockRejectedValue({ code: 404, message: 'not found' });
    mockDbCreateDocument.mockResolvedValue(createdProfile);
    mockDbListDocuments.mockImplementation(async (_dbId: string, collectionId: string) => {
      if (collectionId === 'memberships') {
        return { documents: [] };
      }
      return { documents: [] };
    });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    await act(async () => {
      await latest?.login(' alice@example.com ', ' pw ');
    });

    expect(mockCreateEmailPasswordSession).toHaveBeenCalledWith('alice@example.com', 'pw');
    expect(mockDbCreateDocument).toHaveBeenCalledWith('db_1', 'profiles', 'user_123', {
      displayName: 'Alice',
      bio: 'New member',
      avatarUrl: null,
      status: 'online',
      availableToWork: false,
      topSkills: [],
    });
    expect(latest?.user?.$id).toBe('user_123');
    expect(latest?.profile?.$id).toBe('user_123');
    expect(latest?.membership).toBeNull();

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('logout treats missing session as logged out and still clears vault', async () => {
    const currentUser = { $id: 'user_9', name: 'Bob' };
    const profile = { $id: 'user_9', displayName: 'Bob' };
    const membership = { $id: 'm1', userId: 'user_9', communityId: 'c1', role: 'member' };

    mockAccountGet.mockResolvedValue(currentUser);
    mockDbGetDocument.mockResolvedValue(profile);
    mockDbListDocuments.mockImplementation(async (_dbId: string, collectionId: string) => {
      if (collectionId === 'memberships') {
        return { documents: [membership] };
      }
      return { documents: [] };
    });
    mockDeleteSession.mockRejectedValue({ code: 401, message: 'Missing scopes' });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false && latest.user));

    await act(async () => {
      await latest?.logout();
    });

    expect(mockDeleteSession).toHaveBeenCalledWith('current');
    expect(mockClearVault).toHaveBeenCalledTimes(1);
    expect(latest?.user).toBeNull();
    expect(latest?.profile).toBeNull();
    expect(latest?.membership).toBeNull();

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('blocks admin account login and clears active session', async () => {
    const currentUser = { $id: 'admin_1', name: 'Admin User' };

    mockAccountGet
      .mockRejectedValueOnce(new Error('No active session'))
      .mockResolvedValueOnce(currentUser);
    mockCreateEmailPasswordSession.mockResolvedValue(undefined);
    mockTeamsListMemberships.mockResolvedValueOnce({
      memberships: [{ userId: 'admin_1' }],
    });
    mockDeleteSession.mockResolvedValue(undefined);

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    let blockedMessage = '';
    await act(async () => {
      try {
        await latest?.login('admin@example.com', 'pw');
      } catch (error) {
        blockedMessage = (error as Error).message;
      }
    });

    expect(blockedMessage).toContain(
      'Admin accounts are not allowed in the mobile member app.'
    );
    expect(mockDeleteSession).toHaveBeenCalledWith('current');
    expect(latest?.user).toBeNull();

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('requires OTP verification before signup completes', async () => {
    const currentUser = { $id: 'otp_user_1', name: 'Alice', email: 'alice@example.com' };
    const createdProfile = { $id: 'otp_user_1', displayName: 'Alice' };

    mockAccountGet
      .mockRejectedValueOnce(new Error('No active session'))
      .mockResolvedValueOnce(currentUser);
    mockFunctionsCreateExecution
      .mockResolvedValueOnce({
        responseBody: JSON.stringify({ ok: true }),
      })
      .mockResolvedValueOnce({
        responseBody: JSON.stringify({ ok: true }),
      });
    mockCreateEmailToken.mockResolvedValue({
      userId: 'otp_user_1',
      expire: '2026-03-08T12:00:00.000Z',
      phrase: 'quiet river',
    });
    mockDbGetDocument.mockRejectedValueOnce({ code: 404, message: 'not found' });
    mockDbCreateDocument.mockResolvedValue(createdProfile);

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    let challenge: any;
    await act(async () => {
      challenge = await latest?.signup('alice@example.com', 'Password!123', 'Alice');
    });

    expect(challenge).toMatchObject({
      userId: 'otp_user_1',
      email: 'alice@example.com',
    });
    expect(latest?.user).toBeNull();
    expect(mockFunctionsCreateExecution).toHaveBeenNthCalledWith(1, {
      functionId: 'complete_signup',
      body: JSON.stringify({
        action: 'precheck',
        email: 'alice@example.com',
      }),
      async: false,
    });
    expect(mockCreateEmailToken).toHaveBeenCalledWith('generated-id', 'alice@example.com', true);

    await act(async () => {
      await latest?.verifySignupOtp({
        userId: 'otp_user_1',
        email: 'alice@example.com',
        otp: '123456',
        password: ' Password!123 ',
        displayName: 'Alice',
      });
    });

    expect(mockFunctionsCreateExecution).toHaveBeenCalledTimes(2);
    expect(mockFunctionsCreateExecution).toHaveBeenNthCalledWith(2, {
      functionId: 'complete_signup',
      body: JSON.stringify({
        userId: 'otp_user_1',
        email: 'alice@example.com',
        otp: '123456',
        password: 'Password!123',
        displayName: 'Alice',
      }),
      async: false,
    });
    expect(mockCreateEmailPasswordSession).toHaveBeenCalledWith(
      'alice@example.com',
      'Password!123'
    );
    expect(latest?.user?.$id).toBe('otp_user_1');
    expect(latest?.profile?.$id).toBe('otp_user_1');

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('rejects weak passwords before sending OTP', async () => {
    mockAccountGet.mockRejectedValue(new Error('No active session'));

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    let signupError = '';
    await act(async () => {
      try {
        await latest?.signup('alice@example.com', 'password123', 'Alice');
      } catch (error) {
        signupError = (error as Error).message;
      }
    });

    expect(signupError).toBe(PASSWORD_REQUIREMENTS_MESSAGE);
    expect(mockFunctionsCreateExecution).not.toHaveBeenCalled();
    expect(mockCreateEmailToken).not.toHaveBeenCalled();
    expect(mockCreateEmailPasswordSession).not.toHaveBeenCalled();

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('warns about duplicate completed email before sending OTP', async () => {
    mockAccountGet.mockRejectedValue(new Error('No active session'));
    mockFunctionsCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({
        ok: false,
        error: 'An account for this email already exists. Please sign in instead.',
      }),
    });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    let signupError = '';
    await act(async () => {
      try {
        await latest?.signup('taken@example.com', 'Password!123', 'Taken');
      } catch (error) {
        signupError = (error as Error).message;
      }
    });

    expect(signupError).toBe('An account for this email already exists. Please sign in instead.');
    expect(mockFunctionsCreateExecution).toHaveBeenCalledWith({
      functionId: 'complete_signup',
      body: JSON.stringify({
        action: 'precheck',
        email: 'taken@example.com',
      }),
      async: false,
    });
    expect(mockCreateEmailToken).not.toHaveBeenCalled();

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('shows a friendly message for an invalid or expired OTP code', async () => {
    mockAccountGet.mockRejectedValue(new Error('No active session'));
    mockFunctionsCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({ ok: true }),
    });
    mockCreateEmailToken.mockResolvedValue({
      userId: 'otp_user_2',
      expire: '2026-03-08T12:00:00.000Z',
      phrase: 'quiet river',
    });
    mockFunctionsCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({
        ok: false,
        error: 'Invalid token passed in the request.',
      }),
    });
    mockDeleteSession.mockRejectedValue({ code: 401, message: 'Missing scopes' });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AuthProvider, null, React.createElement(Probe))
      );
    });

    await waitForCondition(() => Boolean(latest && latest.loading === false));

    await act(async () => {
      await latest?.signup('alice@example.com', 'Password!123', 'Alice');
    });

    let otpError = '';
    await act(async () => {
      try {
        await latest?.verifySignupOtp({
          userId: 'otp_user_2',
          email: 'alice@example.com',
          otp: '000000',
          password: 'Password!123',
          displayName: 'Alice',
        });
      } catch (error) {
        otpError = (error as Error).message;
      }
    });

    expect(otpError).toBe('The verification code is incorrect or expired. Please try again.');
    expect(mockCreateEmailPasswordSession).not.toHaveBeenCalled();

    await act(async () => {
      renderer!.unmount();
    });
  });
});
