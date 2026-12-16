// Public surface of INT (docs/modules/INT/design.md section 4). INT calls AUD, SET, AUTH and CAND;
// VIS, EXT and the rest reach it through this file, and it reaches VIS only through
// `VisitStateReaderPort`.
export {
  InterviewService,
  VisitStateReaderPort,
  toInterviewView,
  toInterviewerView,
  type CreateInterviewResult,
  type InterviewServiceDeps,
  type OverlapQuery,
  type VisitState,
  type VisitStateReader,
} from './internal/interview-service.js';
