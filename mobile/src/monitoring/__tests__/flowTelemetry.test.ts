import { asCode, createFlowTelemetry, DraftLike, TransitionLike } from '../flowTelemetry';
import { MonitoringEventName } from '../types';

type Tracked = { name: MonitoringEventName; props?: Record<string, unknown> };

function setup() {
    const tracked: Tracked[] = [];
    let t = 1000;
    const ft = createFlowTelemetry(
        (name, props) => tracked.push({ name, props }),
        () => t
    );
    return { tracked, ft, advance: (ms: number) => (t += ms) };
}

const draft = (over: Partial<DraftLike> = {}): DraftLike => ({
    step: 'Ready',
    imageMissing: false,
    prompt: '',
    budget: null,
    ...over,
});
const ok = (d: DraftLike): TransitionLike => ({ accepted: true, draft: d });

describe('asCode', () => {
    it('accepts machine codes and rejects free text', () => {
        expect(asCode('AI_TIMEOUT')).toBe('AI_TIMEOUT');
        expect(asCode('INVALID_TRANSITION:Ready->START_UPLOAD')).toBe('INVALID_TRANSITION');
        expect(asCode('Ảnh quá tối, hãy chụp lại')).toBeNull();
        expect(asCode(undefined)).toBeNull();
    });
});

describe('createFlowTelemetry', () => {
    it('tracks the happy path with analysis duration and poll count', () => {
        const { tracked, ft, advance } = setup();
        const before = draft({ step: 'Editing' });
        ft.onTransition(before, { type: 'IMAGE_SET' }, ok(draft({ step: 'ConsentPending' })));
        ft.onTransition(draft({ step: 'ConsentPending' }), { type: 'ACCEPT_CONSENT' }, ok(draft()));
        ft.onTransition(
            draft(),
            { type: 'START_UPLOAD' },
            ok(draft({ step: 'Uploading', prompt: 'phong ngu', budget: 3000000 }))
        );
        advance(2000);
        ft.onPoll();
        ft.onPoll();
        advance(3000);
        ft.onTransition(
            draft({ step: 'Analyzing' }),
            { type: 'ANALYSIS_SUCCEEDED' },
            ok(draft({ step: 'Succeeded' }))
        );
        ft.onResultViewed();

        expect(tracked.map((e) => e.name)).toEqual([
            'photo_selected',
            'consent_accepted',
            'analyze_tapped',
            'analysis_finished',
            'result_viewed',
        ]);
        expect(tracked[2].props).toEqual({ has_prompt: true, has_budget: true });
        expect(tracked[3].props).toEqual({
            outcome: 'succeeded',
            error_code: null,
            total_ms: 5000,
            polls: 2,
        });
    });

    it('does not send the prompt text or the budget value', () => {
        const { tracked, ft } = setup();
        ft.onTransition(
            draft(),
            { type: 'START_UPLOAD' },
            ok(draft({ step: 'Uploading', prompt: 'địa chỉ nhà tôi', budget: 5000000 }))
        );
        const serialized = JSON.stringify(tracked);
        expect(serialized).not.toContain('địa chỉ');
        expect(serialized).not.toContain('5000000');
    });

    it('records a blocked double tap as upload_blocked', () => {
        const { tracked, ft } = setup();
        ft.onTransition(
            draft({ step: 'Uploading' }),
            { type: 'START_UPLOAD' },
            { accepted: false, reason: 'ALREADY_UPLOADING', draft: draft({ step: 'Uploading' }) }
        );
        expect(tracked).toEqual([
            { name: 'upload_blocked', props: { reason: 'ALREADY_UPLOADING', step: 'Uploading' } },
        ]);
    });

    it('records failures and rejections with their machine code', () => {
        const { tracked, ft } = setup();
        ft.onTransition(
            draft({ step: 'Analyzing' }),
            { type: 'ANALYSIS_FAILED', reason: 'AI_TIMEOUT' },
            ok(draft({ step: 'Failed' }))
        );
        ft.onTransition(
            draft({ step: 'Analyzing' }),
            { type: 'ANALYSIS_REJECTED', reason: 'TOO_DARK' },
            ok(draft({ step: 'Rejected' }))
        );
        expect(tracked[0].props).toMatchObject({ outcome: 'failed', error_code: 'AI_TIMEOUT' });
        expect(tracked[1].props).toMatchObject({ outcome: 'rejected', error_code: 'TOO_DARK' });
    });

    it('only counts a pause as an interruption while a request is in flight', () => {
        const { tracked, ft } = setup();
        ft.onTransition(draft({ step: 'Editing' }), { type: 'PAUSE_FLOW' }, ok(draft({ step: 'Paused' })));
        ft.onTransition(
            draft({ step: 'Analyzing' }),
            { type: 'PAUSE_FLOW' },
            ok(draft({ step: 'Paused' }))
        );
        ft.onTransition(
            draft({ step: 'Paused' }),
            { type: 'RESUME_FLOW' },
            ok(draft({ step: 'Analyzing' }))
        );
        expect(tracked).toEqual([
            { name: 'flow_interrupted', props: { step: 'Analyzing' } },
            { name: 'flow_resumed', props: { to_step: 'Analyzing' } },
        ]);
    });

    it('resets timing between analyses', () => {
        const { tracked, ft, advance } = setup();
        ft.onTransition(draft(), { type: 'START_UPLOAD' }, ok(draft({ step: 'Uploading' })));
        advance(1000);
        ft.onTransition(draft({ step: 'Analyzing' }), { type: 'ANALYSIS_FAILED' }, ok(draft({ step: 'Failed' })));
        ft.onTransition(draft({ step: 'Failed' }), { type: 'RETRY_UPLOAD' }, ok(draft({ step: 'Uploading' })));
        advance(500);
        ft.onTransition(draft({ step: 'Analyzing' }), { type: 'ANALYSIS_SUCCEEDED' }, ok(draft({ step: 'Succeeded' })));
        const finished = tracked.filter((e) => e.name === 'analysis_finished');
        expect(finished[0].props?.total_ms).toBe(1000);
        expect(finished[1].props?.total_ms).toBe(500);
    });
});

test('each review phase has its own telemetry label', () => {
    const { tracked, ft } = setup();
    const preparing = draft({ phase: 'needs' });
    ft.onTransition(preparing, { type: 'START_UPLOAD' }, ok(preparing));
    ft.onTransition({ ...preparing, step: 'Analyzing' }, { type: 'ANALYSIS_SUCCEEDED' }, ok({ ...preparing, phase: 'plan' }));
    expect(tracked[0].props?.phase).toBe('needs');
    expect(tracked[1].props?.phase).toBe('needs');
});
