import { Sink } from '../types';

export function createConsoleSink(): Sink {
    return {
        name: 'console',
        handleEvent(event) {
            console.log(`[monitor] ${event.name}`, JSON.stringify(event.props));
        },
        handleError(error, context) {
            console.warn('[monitor] error', error, JSON.stringify(context));
        },
    };
}
