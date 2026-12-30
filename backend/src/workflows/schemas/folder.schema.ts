import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type FolderDocument = HydratedDocument<Folder>;

@Schema({ timestamps: true, versionKey: false })
export class Folder {
  @Prop({ required: true, trim: true, maxlength: 80 }) name!: string;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) ownerId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, default: null, index: true }) teamId?: Types.ObjectId | null;
  createdAt!: Date;
  updatedAt!: Date;
}

export const FolderSchema = SchemaFactory.createForClass(Folder);
FolderSchema.index({ ownerId: 1, teamId: 1, name: 1 }, { unique: true, name: 'folder_name_per_owner_team' });
