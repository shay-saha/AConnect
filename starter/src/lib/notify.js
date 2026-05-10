import { goeyToast } from "goey-toast";

const withDuration = (options = {}, displayDuration) => {
  const timing = options.timing || {};
  return {
    ...options,
    timing: {
      ...timing,
      displayDuration: timing.displayDuration ?? displayDuration,
    },
  };
};

export function getErrorMessage(error, fallback = "Something went wrong.") {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error.message === "string" && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

export const notify = {
  success(title, options = {}) {
    return goeyToast.success(title, withDuration(options, 2800));
  },
  error(title, options = {}) {
    return goeyToast.error(title, withDuration(options, 6000));
  },
  warning(title, options = {}) {
    return goeyToast.warning(title, withDuration(options, 4500));
  },
  info(title, options = {}) {
    return goeyToast.info(title, withDuration(options, 3200));
  },
  promise(promise, data) {
    return goeyToast.promise(promise, data);
  },
  dismiss(toastId) {
    return goeyToast.dismiss(toastId);
  },
};
