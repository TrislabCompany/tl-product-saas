import { installClientErrorReporting } from "@trislabcompany/framework-ui";

/**
 * Reports the browser's errors (window errors, unhandled rejections and the route error element's) to this app's BFF,
 * `POST /bff/client-errors`, which logs them without personal data (D-48). Called once, from main.tsx, before the app
 * renders. The reporter dedupes, caps reports per page load and never throws.
 */
export const { reporter: clientErrorReporter } = installClientErrorReporting();
