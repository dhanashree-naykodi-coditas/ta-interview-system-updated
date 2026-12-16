// Public surface of CAND (docs/modules/CAND/design.md section 4). CAND calls AUD only; INT and VIS
// reach it through `CandidateReferenceHandlerPort`, never the other way round.
export {
  CandidateReferenceHandlerPort,
  CandidateService,
  toView as candidateToView,
  type CandidateReferenceHandler,
  type CandidateServiceDeps,
} from './internal/candidate-service.js';
export {
  maskEmail,
  maskPhone,
  nameKey,
  normaliseEmail,
  normalisePhone,
} from './internal/normalise.js';
