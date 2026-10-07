export class DiagnosticsTracker {
  stages: Record<string, any> = {
    S0_Environment: {},
    S1_Session: {},
    S2_QRLink: {},
    S3_GuestPage: {},
    S4_SignalingWS: {},
    S5_Approval: {},
    S6_SignalExchange: { offersSent: 0, offersReceived: 0, answersSent: 0, answersReceived: 0, iceSent: 0, iceReceived: 0, decryptionFailures: 0 },
    S7_ICE: { transitions: [], localCandidateTypes: {}, iceServers: [], errors: [] },
    S8_DataChannel: {},
    S9_SelectedPath: {}
  };

  recordStage(stage: string, data: any) {
    if (!this.stages[stage]) {
      this.stages[stage] = {};
    }
    
    // For specific array/counter fields, handle them specially if needed,
    // otherwise just merge.
    if (stage === 'S6_SignalExchange' && data) {
        for (const [k, v] of Object.entries(data)) {
            if (typeof v === 'number') {
                this.stages[stage][k] = (this.stages[stage][k] || 0) + v;
            }
        }
    } else if (stage === 'S7_ICE' && data.transition) {
        this.stages[stage].transitions.push({ ts: new Date().toISOString(), val: data.transition });
    } else if (stage === 'S7_ICE' && data.localCandidateType) {
        const type = data.localCandidateType;
        this.stages[stage].localCandidateTypes[type] = (this.stages[stage].localCandidateTypes[type] || 0) + 1;
    } else if (stage === 'S7_ICE' && data.error) {
        this.stages[stage].errors.push({ ts: new Date().toISOString(), err: data.error });
    } else if (stage === 'S7_ICE' && data.iceServers) {
        this.stages[stage].iceServers = data.iceServers;
    } else {
        this.stages[stage] = {
            timestamp: new Date().toISOString(),
            ...this.stages[stage],
            ...data
        };
    }
    console.log(`[Diagnostics] ${stage}`, data);
  }

  getStages() {
    return this.stages;
  }
}

export const diagnostics = new DiagnosticsTracker();

// Initialize S0
if (typeof window !== 'undefined') {
  diagnostics.recordStage('S0_Environment', {
    isSecureContext: window.isSecureContext,
    cryptoSubtleType: typeof window.crypto?.subtle,
    rtcPeerConnectionType: typeof window.RTCPeerConnection,
    origin: window.location.origin
  });
}
