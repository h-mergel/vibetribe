/** VIBETRIBE_NO_ACCOUNT=1: no credentials read and no `claude` lookup, on both platforms. */
export const noAccount = (env: NodeJS.ProcessEnv): boolean => env.VIBETRIBE_NO_ACCOUNT === "1";
