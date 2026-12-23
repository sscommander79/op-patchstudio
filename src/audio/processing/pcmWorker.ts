import { answerPcmRequest, type PcmReply, type PcmRequest } from './kernels';

/** Dedicated worker entry. It holds no project state: each request is complete in itself. */
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<PcmRequest>) => void) | null;
  onmessageerror: (() => void) | null;
  postMessage: (reply: PcmReply, transfer?: Transferable[]) => void;
};
scope.onmessage = ({ data }) => {
  const { reply, transfer } = answerPcmRequest(data);
  scope.postMessage(reply, transfer);
};
scope.onmessageerror = () => scope.postMessage({ type: 'unreadable' });
scope.postMessage({ type: 'ready' });
