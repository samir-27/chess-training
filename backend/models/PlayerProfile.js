import mongoose from 'mongoose';

const playerProfileSchema = new mongoose.Schema({
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AnonymousSession',
    required: true,
    unique: true,
    index: true
  },
  schemaVersion: { type: Number, default: 7 },
  usernameKey: { type: String, default: '', maxlength: 256 },
  status: {
    type: String,
    enum: ['insufficient_data', 'descriptive_only', 'weak_separation', 'full_ml'],
    required: true
  },
  message: { type: String, default: '', maxlength: 500 },
  analyzedGameCount: { type: Number, default: 0, min: 0 },
  latestAnalysisId: { type: String, default: null, maxlength: 64 },
  sampleStats: { type: mongoose.Schema.Types.Mixed, default: null },
  descriptive: { type: mongoose.Schema.Types.Mixed, default: null },
  clustering: { type: mongoose.Schema.Types.Mixed, default: null },
  trends: { type: mongoose.Schema.Types.Mixed, default: null },
  recommendations: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true, minimize: false });

export default mongoose.models.PlayerProfile || mongoose.model('PlayerProfile', playerProfileSchema);
