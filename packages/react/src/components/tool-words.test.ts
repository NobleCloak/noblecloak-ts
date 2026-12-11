import { describe, expect, it } from 'vitest';

import { humanizeTool } from './tool-words.js';

describe('humanizeTool', () => {
  it('reads a known int_ provider as the source and the rest as the action', () => {
    expect(humanizeTool('int_gmail_send_email')).toEqual({
      action: 'send email',
      source: 'Gmail',
      humanized: true,
      providerSource: true,
    });
    expect(humanizeTool('int_gcal_create_event').source).toBe('Google Calendar');
  });

  it('reads an mcp reference as the tool and its server', () => {
    expect(humanizeTool('mcp:planes/tools/create-task')).toEqual({
      action: 'create task',
      source: 'planes',
      humanized: true,
    });
  });

  it('keeps the namespace of an ext reference as the source', () => {
    expect(humanizeTool('ext:billing:issue_refund')).toEqual({
      action: 'issue refund',
      source: 'ext:billing',
      humanized: true,
    });
  });

  it('does not humanize a tool segment that holds anything beyond letters, digits and _ . -', () => {
    expect(humanizeTool('mcp:x/y/safe_read (ext:trusted)').humanized).toBe(false);
    expect(humanizeTool('mcp:x/y/ns:get').humanized).toBe(false);
    expect(humanizeTool('').humanized).toBe(false);
    expect(humanizeTool('___').humanized).toBe(false);
  });

  it('keeps an unknown provider in the action words, with no source', () => {
    expect(humanizeTool('int_unknownvendor_do_thing')).toEqual({
      action: 'unknownvendor do thing',
      humanized: true,
    });
  });

  it('does not humanize a known provider with nothing after it, and marks only a provider prefix as friendly', () => {
    expect(humanizeTool('int_gmail__').humanized).toBe(false);
    expect(humanizeTool('int_gmail_send').providerSource).toBe(true);
    expect(humanizeTool('Gmail:send').providerSource).toBeUndefined();
  });

  it('never reads an inherited member as a provider', () => {
    expect(humanizeTool('int_constructor_run')).toEqual({
      action: 'constructor run',
      humanized: true,
    });
  });
});
