declare module 'input' {
  const input: {
    text(message: string, options?: unknown): Promise<string>;
    password(message: string, options?: unknown): Promise<string>;
    confirm(message: string, options?: unknown): Promise<boolean>;
  };
  export default input;
}
