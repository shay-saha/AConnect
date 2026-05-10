import type { Models } from "appwrite";

export type AuthUser = Models.User<Models.Preferences>;

export type OnboardingStatus = "done" | "not_answered" | "needs_update";

export type Profile = {
  $id: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string | null;
  status?: string | null;
  tags?: string[];
  memberType?: string | null;
  onboardingStatus?: OnboardingStatus;
  onboardingVersion?: number;
  onboardingAnswers?: string;
};

export type Membership = {
  $id: string;
  userId: string;
  communityId: string;
  role: string;
};

export type SignupOtpChallenge = {
  userId: string;
  email: string;
  expire: string;
  phrase: string;
};

export type AuthContextValue = {
  user: AuthUser | null;
  profile: Profile | null;
  membership: Membership | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<SignupOtpChallenge>;
  verifySignupOtp: (input: {
    userId: string;
    email: string;
    otp: string;
    password: string;
    displayName: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshMembership: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};
