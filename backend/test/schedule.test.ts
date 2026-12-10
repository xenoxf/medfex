import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ScheduleService } from "../src/services/promotion/ScheduleService.js"
import { NotificationService } from "../src/services/promotion/NotificationService.js"
import { AuditService } from "../src/services/promotion/AuditService.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "medfex-sched-"))
  const campaignsDir = join(dir, "campaigns")
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(new WorkspaceService(campaignsDir).createWorkspace({ prompt: "promociona mi app", appName: "SchedApp" }))
  store.update(campaign.id, { sessionID: "ses_sched" })
  const notifications = new NotificationService(dir)
  const prompts: string[] = []
  const schedules = new ScheduleService({
    dataDir: dir,
    campaigns: store,
    sessions: { prompt: async (_id: string, input: { text: string }) => { prompts.push(input.text) } } as never,
    notifications,
    audit: new AuditService(dir),
  })
  return { campaign, schedules, notifications, prompts }
}

test("queue_release vencida ejecuta, notifica y queda done; futura no corre", async () => {
  const { campaign, schedules, notifications, prompts } = fixture()
  schedules.bookQueue(campaign.id, { channelID: "tinylaunch", inDays: 28 })
  schedules.bookQueue(campaign.id, { channelID: "makerhunt", inDays: -1 })
  const executed = await schedules.tick()
  assert.equal(executed.length, 1)
  assert.equal(executed[0]!.channelID, "makerhunt")
  assert.equal(executed[0]!.status, "done")
  assert.match(prompts[0]!, /MakerHunt|makerhunt/)
  assert.equal(notifications.list({ campaignID: campaign.id }).length, 1)
  assert.equal(notifications.unreadCount(campaign.id), 1)
  notifications.markAllRead(campaign.id)
  assert.equal(notifications.unreadCount(campaign.id), 0)
})

test("weekly_review recurrente se reprograma a +7 días", async () => {
  const { campaign, schedules } = fixture()
  const job = schedules.create(campaign.id, { kind: "weekly_review", inHours: -1, recurDays: 7 })
  const executed = await schedules.tick()
  assert.equal(executed[0]!.id, job.id)
  assert.equal(executed[0]!.status, "pending")
  assert.ok(executed[0]!.runAt > Date.now())
})

test("cancelación persiste y no ejecuta", async () => {
  const { campaign, schedules } = fixture()
  const job = schedules.create(campaign.id, { kind: "custom", text: "hola", inHours: -2 })
  schedules.cancel(job.id)
  assert.equal((await schedules.tick()).length, 0)
  assert.equal(schedules.list(campaign.id)[0]!.status, "cancelled")
})
