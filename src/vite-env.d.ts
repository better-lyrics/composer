/// <reference types="vite/client" />

declare module "*.css" {
  const content: string;
  export default content;
}

declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
declare const __ORT_PATH__: string;
declare const __LITERT_PATH__: string;
