import { Fail } from '../http';
// EROQ adapter. Implement submit() and the webhook only from EROQ's real API docs.
export const music = {
  ready: false,
  async submit(_input: { lyrics: string; genre: string; duration: number }): Promise<string> { throw new Fail(503, 'Music generation is not connected yet'); },
};
