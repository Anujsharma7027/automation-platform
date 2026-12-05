import { NotFoundException } from '@nestjs/common';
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
});
