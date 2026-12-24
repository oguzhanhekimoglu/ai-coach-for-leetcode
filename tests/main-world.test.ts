// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SRC_CS, SRC_MAIN } from '../src/shared/types';

const setUrl = (url: string) => {
  (window as any).happyDOM.setURL(url);
};

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

const makeModel = (lang: string, value: string) => ({
  getLanguageId: () => lang,
  getValue: () => value,
  getValueLength: () => value.length,
});

const fetchStub = vi.fn();
let postSpy: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  setUrl('https://leetcode.com/problems/two-sum/');
  (window as any).monaco = {
    editor: {
      getEditors: () => [
        { getModel: () => makeModel('plaintext', 'a'.repeat(500)) },
        { getModel: () => makeModel('python', 'def twoSum(nums, target):\n    return []') },
      ],
    },
  };
  vi.stubGlobal('fetch', fetchStub);
  postSpy = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
  await import('../src/content/main-world');
});

beforeEach(() => {
  setUrl('https://leetcode.com/problems/two-sum/');
  postSpy.mockClear();
  fetchStub.mockReset();
});

describe('main-world script', () => {
  it('picks the non-plaintext Monaco model for GET_CODE', () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { source: SRC_CS, type: 'GET_CODE', id: 'req-1' },
        source: window,
      }),
    );

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith(
      {
        source: SRC_MAIN,
        type: 'CODE',
        id: 'req-1',
        code: 'def twoSum(nums, target):\n    return []',
        lang: 'python',
      },
      'https://leetcode.com',
    );
  });

  it('reports a Run check with correct_answer=false as Wrong Answer with the run input', async () => {
    fetchStub
      .mockResolvedValueOnce(new Response(JSON.stringify({ interpret_id: 'runcode_42' })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            state: 'SUCCESS',
            status_msg: 'Accepted',
            correct_answer: false,
            code_answer: ['[0, 2]'],
            expected_code_answer: ['[0, 1]'],
            std_output_list: ['dbg'],
            total_correct: 1,
            total_testcases: 3,
          }),
        ),
      );

    await window.fetch('https://leetcode.com/problems/two-sum/interpret_solution/', {
      method: 'POST',
      body: JSON.stringify({ data_input: '[2,7,11,15]\n9' }),
    });
    await window.fetch('https://leetcode.com/submissions/detail/runcode_42/check/');
    await flush();

    expect(postSpy).toHaveBeenCalledTimes(1);
    const [payload, origin] = postSpy.mock.calls[0];
    expect(origin).toBe('https://leetcode.com');
    expect(payload).toMatchObject({
      source: SRC_MAIN,
      type: 'RESULT',
      result: {
        kind: 'run',
        status: 'Wrong Answer',
        input: '[2,7,11,15]\n9',
        output: '[0, 2]',
        expected: '[0, 1]',
        stdout: 'dbg',
        passed: 1,
        total: 3,
      },
    });
  });

  it('parses a submit check response and ignores pending responses', async () => {
    fetchStub.mockResolvedValueOnce(new Response(JSON.stringify({ state: 'PENDING' }))).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          state: 'SUCCESS',
          status_msg: 'Wrong Answer',
          last_testcase: '[3,2,4]\n6',
          code_output: '[0,0]',
          expected_output: '[1,2]',
          std_output: 'trace',
          total_correct: 12,
          total_testcases: 63,
        }),
      ),
    );

    await window.fetch('https://leetcode.com/submissions/detail/987654/check/');
    await flush();
    expect(postSpy).not.toHaveBeenCalled();

    await window.fetch('https://leetcode.com/submissions/detail/987654/check/');
    await flush();

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toMatchObject({
      source: SRC_MAIN,
      type: 'RESULT',
      result: {
        kind: 'submit',
        status: 'Wrong Answer',
        input: '[3,2,4]\n6',
        output: '[0,0]',
        expected: '[1,2]',
        stdout: 'trace',
        passed: 12,
        total: 63,
      },
    });
  });

  it('reports nothing on a contest URL', async () => {
    setUrl('https://leetcode.com/contest/weekly-contest-400/problems/two-sum/');
    fetchStub
      .mockResolvedValueOnce(new Response(JSON.stringify({ interpret_id: 'runcode_99' })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            state: 'SUCCESS',
            status_msg: 'Accepted',
            correct_answer: false,
            code_answer: ['0'],
            expected_code_answer: ['1'],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            state: 'SUCCESS',
            status_msg: 'Accepted',
            total_correct: 10,
            total_testcases: 10,
          }),
        ),
      );

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { source: SRC_CS, type: 'GET_CODE', id: 'contest-1' },
        source: window,
      }),
    );
    await window.fetch('https://leetcode.com/problems/two-sum/interpret_solution/', {
      method: 'POST',
      body: JSON.stringify({ data_input: '[1,2]' }),
    });
    await window.fetch('https://leetcode.com/submissions/detail/runcode_99/check/');
    await window.fetch('https://leetcode.com/submissions/detail/555555/check/');
    await flush();

    expect(postSpy).not.toHaveBeenCalled();
  });
});
