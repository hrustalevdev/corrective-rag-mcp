import { describe, expect, it, vi } from 'vitest';
import { ProgressTracker } from '../tracker.js';

describe('ProgressTracker', () => {
  describe('measureBatch', () => {
    it('returns the wrapped function result', async () => {
      const tracker = new ProgressTracker();
      const vectors = [[1, 2, 3]];
      const embed = tracker.measureBatch(async () => vectors, { totalBatches: 1 });
      expect(await embed(['hello'])).toBe(vectors);
    });

    it('calls the wrapped function with the same contents', async () => {
      const tracker = new ProgressTracker();
      const fn = vi.fn().mockResolvedValue([]);
      const embed = tracker.measureBatch(fn, { totalBatches: 1 });
      await embed(['a', 'b', 'c']);
      expect(fn).toHaveBeenCalledWith(['a', 'b', 'c']);
    });

    it('propagates error from wrapped function', async () => {
      const tracker = new ProgressTracker();
      const fn = vi.fn().mockRejectedValue(new Error('embed failed'));
      const embed = tracker.measureBatch(fn, { totalBatches: 1 });
      await expect(embed(['a'])).rejects.toThrow('embed failed');
    });

    it('handles empty contents array without division by zero', async () => {
      const tracker = new ProgressTracker();
      const fn = vi.fn().mockResolvedValue([]);
      const embed = tracker.measureBatch(fn, { totalBatches: 1 });
      await expect(embed([])).resolves.toEqual([]);
    });

    it('tracks batch count across multiple calls', async () => {
      const tracker = new ProgressTracker();
      const fn = vi.fn().mockResolvedValue([]);
      const embed = tracker.measureBatch(fn, { totalBatches: 3 });
      await embed(['a']);
      await embed(['b']);
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.onError(new Error('stop'));
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('2/3'));
      spy.mockRestore();
    });
  });

  describe('onDone', () => {
    it('logs avg 0 tok/s when called without any batches', () => {
      const tracker = new ProgressTracker();
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.onDone(0);
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('~0 tok/s'));
      spy.mockRestore();
    });

    it('logs total chunk count', () => {
      const tracker = new ProgressTracker();
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.onDone(754);
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('754 chunks'));
      spy.mockRestore();
    });
  });

  describe('onError', () => {
    it('logs error message', () => {
      const tracker = new ProgressTracker();
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.onError(new Error('connection refused'));
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('connection refused'));
      spy.mockRestore();
    });

    it('handles non-Error values', () => {
      const tracker = new ProgressTracker();
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.onError('something went wrong');
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('something went wrong'));
      spy.mockRestore();
    });

    it('omits batch info when no batches were processed', () => {
      const tracker = new ProgressTracker();
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.onError(new Error('fail'));
      expect(spy).toHaveBeenCalledWith(expect.not.stringContaining('/'));
      spy.mockRestore();
    });
  });

  describe('wrapLlmCall', () => {
    it('returns the wrapped function result', async () => {
      const tracker = new ProgressTracker();
      const fakeResult = { content: 'hello' };
      const fn = vi.fn().mockResolvedValue(fakeResult);
      const { result } = await tracker.wrapLlmCall(fn);
      expect(result).toBe(fakeResult);
    });

    it('computes tokensPerSec from Ollama response_metadata', async () => {
      const tracker = new ProgressTracker();
      const fakeResult = {
        content: 'hello',
        response_metadata: {
          eval_count: 100,
          eval_duration: 500_000_000, // 0.5 s in nanoseconds
        },
      };
      const { tokensPerSec } = await tracker.wrapLlmCall(vi.fn().mockResolvedValue(fakeResult));
      expect(tokensPerSec).toBe(200); // 100 / 0.5
    });

    it('returns tokensPerSec 0 when response_metadata is absent', async () => {
      const tracker = new ProgressTracker();
      const { tokensPerSec } = await tracker.wrapLlmCall(
        vi.fn().mockResolvedValue({ content: 'hello' }),
      );
      expect(tokensPerSec).toBe(0);
    });
  });

  describe('notifyRagStep', () => {
    it('logs the message to stderr', () => {
      const tracker = new ProgressTracker();
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.notifyRagStep('Rewriting query...');
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('Rewriting query...'));
      spy.mockRestore();
    });

    it('sends MCP notification when progressToken is present', () => {
      const sendNotification = vi.fn().mockResolvedValue(undefined);
      const ctx = { _meta: { progressToken: 'tok42' }, sendNotification };
      const tracker = new ProgressTracker(ctx);
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      tracker.notifyRagStep('Grading 5 chunks...');
      expect(sendNotification).toHaveBeenCalledOnce();
      const notification = sendNotification.mock.calls[0][0];
      expect(notification.params.message).toBe('Grading 5 chunks...');
      expect(notification.params.progress).toBe(1);
      expect(notification.params.total).toBeUndefined();
      spy.mockRestore();
    });
  });
});
