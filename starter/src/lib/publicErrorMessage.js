const containsSensitiveInfrastructureText = (message) =>
  /appwrite|endpoint|project|database|collection|bucket|team|permission|scope|role|document/i.test(
    String(message || "")
  );

export const getPublicErrorMessage = (error, fallbackMessage) => {
  const fallback = String(fallbackMessage || "Something went wrong. Please try again.");
  const rawMessage = String(error?.message || "").trim();
  const normalized = rawMessage.toLowerCase();
  const code = Number(error?.code);

  if (!rawMessage) {
    return fallback;
  }

  if (code === 401) {
    return "Your session expired. Please sign in again.";
  }

  if (code === 403 || normalized.includes("not authorized") || normalized.includes("permission")) {
    return "You do not have permission to perform this action.";
  }

  if (code === 404) {
    return "The requested resource could not be found.";
  }

  if (containsSensitiveInfrastructureText(rawMessage)) {
    return fallback;
  }

  if (normalized.includes("invalid credentials")) {
    return "Invalid email or password.";
  }

  if (normalized.includes("network")) {
    return fallback;
  }

  return fallback;
};
