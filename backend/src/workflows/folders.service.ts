import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Folder } from './schemas/folder.schema';
import { Workflow } from './schemas/workflow.schema';
import { WorkflowRun } from './schemas/workflow-run.schema';
import { TriggerScheduler } from './trigger-scheduler.service';

@Injectable()
export class FoldersService {
  constructor(
    @InjectModel(Folder.name) private readonly folders: Model<Folder>,
    @InjectModel(Workflow.name) private readonly workflows: Model<Workflow>,
    @InjectModel(WorkflowRun.name) private readonly runs: Model<WorkflowRun>,
    private readonly scheduler: TriggerScheduler,
  ) {}

  async list(ownerId: string) {
    const owner = new Types.ObjectId(ownerId);
    const [folders, counts] = await Promise.all([
      this.folders.find({ ownerId: owner, teamId: null }).sort({ createdAt: 1, _id: 1 }).lean().exec(),
      this.workflows.aggregate([{ $match: { userId: owner } }, { $group: { _id: '$folderId', count: { $sum: 1 } } }]).exec(),
    ]);
    const byId = new Map(counts.map((item) => [String(item._id), item.count]));
    const folderIds = folders.map((folder) => folder._id);
    const previews = folderIds.length ? await this.workflows.aggregate<{ _id: Types.ObjectId; nodes?: { key?: string; parent?: string | null; icon?: string }[] }>([
      { $match: { userId: owner, folderId: { $in: folderIds } } },
      { $sort: { updatedAt: -1, _id: -1 } },
      { $project: { folderId: 1, nodes: { $map: { input: { $ifNull: ['$canvas.nodes', []] }, as: 'node', in: { key: '$$node.key', parent: '$$node.parent', icon: '$$node.icon' } } } } },
      { $group: { _id: '$folderId', nodes: { $first: '$nodes' } } },
    ]).exec() : [];
    const previewById = new Map(previews.map((item) => [String(item._id), firstTwoIcons(item.nodes ?? [])]));
    return folders.map((folder) => ({ id: String(folder._id), name: folder.name, teamId: null, coverVariant: folder.coverVariant, workflowCount: byId.get(String(folder._id)) ?? 0, previewIcons: previewById.get(String(folder._id)) ?? [] }));
  }

  async create(ownerId: string, name: string, coverVariant?: 'white' | 'yellow') {
    const clean = this.cleanName(name);
    const folder = await this.folders.create({ ownerId: new Types.ObjectId(ownerId), teamId: null, name: clean, ...(coverVariant ? { coverVariant } : {}) });
    return { id: folder.id, name: folder.name, teamId: null, coverVariant: folder.coverVariant, workflowCount: 0 };
  }

  async rename(ownerId: string, id: string, name: string) {
    const folder = await this.findOwned(ownerId, id);
    folder.name = this.cleanName(name);
    await folder.save();
    return { id: folder.id, name: folder.name, teamId: null, coverVariant: folder.coverVariant };
  }

  async move(ownerId: string, workflowIds: string[], folderId: string | null) {
    if (!workflowIds.length || workflowIds.length > 100 || workflowIds.some((id) => !isValidObjectId(id))) throw new BadRequestException('Choose valid workflows to move');
    const owner = new Types.ObjectId(ownerId);
    const ids = workflowIds.map((id) => new Types.ObjectId(id));
    if (folderId !== null) await this.findOwned(ownerId, folderId);
    const ownedCount = await this.workflows.countDocuments({ _id: { $in: ids }, userId: owner }).exec();
    if (ownedCount !== ids.length) throw new NotFoundException('One or more workflows were not found');
    const result = await this.workflows.updateMany({ _id: { $in: ids }, userId: owner }, { $set: { folderId: folderId ? new Types.ObjectId(folderId) : null } }).exec();
    return { moved: result.modifiedCount, folderId };
  }

  async remove(ownerId: string, id: string) {
    const folder = await this.findOwned(ownerId, id);
    const owned = { userId: folder.ownerId, folderId: folder._id };
    const workflows = await this.workflows.find(owned).select('_id status').lean().exec();
    await this.workflows.updateMany({ ...owned, status: 'active' }, { $set: { status: 'paused', statusReason: 'Folder deleted.' } }).exec();
    await Promise.all(workflows.filter((item) => item.status === 'active').map((item) => this.scheduler.unschedule(String(item._id))));
    const workflowIds = workflows.map((item) => item._id);
    if (workflowIds.length) {
      await this.runs.updateMany({ workflowId: { $in: workflowIds }, userId: folder.ownerId, status: { $in: ['queued', 'running'] } }, { $set: { status: 'failed', error: 'Folder deleted; workflow run stopped.', finishedAt: new Date() } }).exec();
      await this.runs.deleteMany({ workflowId: { $in: workflowIds }, userId: folder.ownerId }).exec();
      await this.workflows.deleteMany(owned).exec();
    }
    await this.folders.deleteOne({ _id: folder._id, ownerId: folder.ownerId, teamId: null }).exec();
    return { id, deleted: true, workflowsDeleted: workflows.length };
  }

  private async findOwned(ownerId: string, id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Folder not found');
    const folder = await this.folders.findOne({ _id: id, ownerId: new Types.ObjectId(ownerId), teamId: null }).exec();
    if (!folder) throw new NotFoundException('Folder not found');
    return folder;
  }

  private cleanName(name: string) {
    const clean = name.trim();
    if (!clean || clean.length > 80) throw new BadRequestException('Folder name must be between 1 and 80 characters');
    return clean;
  }
}

function firstTwoIcons(nodes: { key?: string; parent?: string | null; icon?: string }[]) {
  const queue = nodes.filter((node) => !node.parent);
  const seen = new Set<string>();
  const icons: string[] = [];
  while (queue.length && icons.length < 2) {
    const node = queue.shift()!;
    if (node.icon && !seen.has(node.icon)) { seen.add(node.icon); icons.push(node.icon); }
    queue.push(...nodes.filter((child) => child.parent === node.key));
  }
  return icons;
}
