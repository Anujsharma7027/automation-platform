import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { WorkflowsService } from './workflows.service';

const USER_ID = new Types.ObjectId().toString();
const WORKFLOW_ID = new Types.ObjectId().toString();
const RUN_ID = new Types.ObjectId().toString();

function query<T>(value: T) {
  return {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  };
}

function harness(run: Record<string, unknown> | null) {
  const runs = {
    findOne: jest.fn(() => query(run)),
    deleteOne: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ deletedCount: 1 }) })),
  };
  const workflows = {
    findOne: jest.fn(),
  };
  const service = new WorkflowsService(
    workflows as never,
    runs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, workflows, runs };
}

describe('WorkflowsService run reads', () => {
  it('gets manual-run status with one projected query and no workflow lookup', async () => {
    const { service, workflows, runs } = harness({
      _id: new Types.ObjectId(RUN_ID),
      workflowId: new Types.ObjectId(WORKFLOW_ID),
      status: 'running',
      createdAt: new Date(),
    });

    await expect(service.getRunStatus(USER_ID, WORKFLOW_ID, RUN_ID)).resolves.toMatchObject({
      id: RUN_ID,
      workflowId: WORKFLOW_ID,
      status: 'running',
    });

    expect(workflows.findOne).not.toHaveBeenCalled();
    expect(runs.findOne).toHaveBeenCalledWith({
      _id: RUN_ID,
      workflowId: new Types.ObjectId(WORKFLOW_ID),
      userId: new Types.ObjectId(USER_ID),
    });
    const statusQuery = runs.findOne.mock.results[0].value;
    expect(statusQuery.select).toHaveBeenCalledWith('_id workflowId status error finishedAt createdAt');
    expect(statusQuery.lean).toHaveBeenCalled();
  });

  it('does not query Mongo for malformed run identifiers', async () => {
    const { service, runs } = harness(null);
    await expect(service.getRunStatus(USER_ID, 'bad-id', RUN_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(runs.findOne).not.toHaveBeenCalled();
  });

  it('delegates reconcileRun to WorkflowEngine and rejects malformed ids', async () => {
    const reconcileBlockedRun = jest.fn().mockResolvedValue({
      _id: new Types.ObjectId(RUN_ID),
      workflowId: new Types.ObjectId(WORKFLOW_ID),
      status: 'queued',
      steps: [],
      createdAt: new Date(),
    });
    const service = new WorkflowsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { reconcileBlockedRun } as never,
      {} as never,
    );

    await expect(service.reconcileRun(USER_ID, 'bad-id', RUN_ID, 'retry_step')).rejects.toBeInstanceOf(NotFoundException);
    expect(reconcileBlockedRun).not.toHaveBeenCalled();

    await expect(service.reconcileRun(USER_ID, WORKFLOW_ID, RUN_ID, 'retry_step')).resolves.toMatchObject({
      id: RUN_ID,
      workflowId: WORKFLOW_ID,
      status: 'queued',
    });
    expect(reconcileBlockedRun).toHaveBeenCalledWith(USER_ID, WORKFLOW_ID, RUN_ID, 'retry_step');
  });

  it('deletes a finished run only after confirming ownership', async () => {
    const { service, runs } = harness({
      _id: new Types.ObjectId(RUN_ID),
      workflowId: new Types.ObjectId(WORKFLOW_ID),
      status: 'succeeded',
    });

    await expect(service.removeRun(USER_ID, WORKFLOW_ID, RUN_ID)).resolves.toEqual({ id: RUN_ID, deleted: true });

    const owner = {
      _id: new Types.ObjectId(RUN_ID),
      workflowId: new Types.ObjectId(WORKFLOW_ID),
      userId: new Types.ObjectId(USER_ID),
    };
    expect(runs.findOne).toHaveBeenCalledWith(owner);
    expect(runs.deleteOne).toHaveBeenCalledWith(owner);
  });

  it.each(['queued', 'running'])('refuses to delete a %s run', async (status) => {
    const { service, runs } = harness({
      _id: new Types.ObjectId(RUN_ID),
      workflowId: new Types.ObjectId(WORKFLOW_ID),
      status,
    });

    await expect(service.removeRun(USER_ID, WORKFLOW_ID, RUN_ID)).rejects.toBeInstanceOf(BadRequestException);
    expect(runs.deleteOne).not.toHaveBeenCalled();
  });
});
