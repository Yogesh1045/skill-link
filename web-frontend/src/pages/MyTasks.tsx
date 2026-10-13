import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, FileText, Briefcase, Send, Loader2 } from "lucide-react";
import { useApp } from "@/store/AppStore";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageTransition, Stagger, Reveal } from "@/components/motion";
import {
  PageHeader, TaskCard, EmptyState, StatusBadge, ProgressBar, Avatar, money, timeAgo,
} from "@/components/common";
import type { Task } from "@/lib/types";

/**
 * Both sides of the ledger: work you've posted and work you've taken on.
 * The status bar shows up on each one so progress is readable without opening
 * anything.
 */
export default function MyTasks() {
  const { myTasks, assignedTasks, appliedTasks, loading } = useApp();
  const [tab, setTab] = useState("posted");

  const counts = {
    posted: myTasks.length,
    working: assignedTasks.length,
    applied: appliedTasks.filter((t) => !t.isAcceptor).length,
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Your work"
          title="My tasks"
          subtitle="Everything you've posted, taken on, or applied for."
          actions={
            <Button asChild variant="gradient">
              <Link to="/create-task"><Plus className="h-4 w-4" /> Post a task</Link>
            </Button>
          }
        />

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-6">
            <TabsTrigger value="posted">Posted ({counts.posted})</TabsTrigger>
            <TabsTrigger value="working">Working on ({counts.working})</TabsTrigger>
            <TabsTrigger value="applied">Applied ({counts.applied})</TabsTrigger>
          </TabsList>

          <TabsContent value="posted">
            {myTasks.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="You haven't posted anything yet"
                description="Post a task and everyone within 3 km who has the skills will see it."
                action={<Button asChild variant="gradient"><Link to="/create-task"><Plus className="h-4 w-4" /> Post a task</Link></Button>}
              />
            ) : (
              <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {myTasks.map((task) => (
                  <Reveal key={task.id}>
                    <TaskCard
                      task={task}
                      footer={task.acceptorId ? <MiniProgress task={task} /> : undefined}
                    />
                  </Reveal>
                ))}
              </Stagger>
            )}
          </TabsContent>

          <TabsContent value="working">
            {assignedTasks.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="No work assigned to you"
                description="Apply for tasks near you. Once a poster hires you, the task lands here with its progress steps."
                action={<Button asChild variant="outline"><Link to="/browse">Browse tasks</Link></Button>}
              />
            ) : (
              <Stagger className="grid gap-4 lg:grid-cols-2">
                {assignedTasks.map((task) => (
                  <Reveal key={task.id}>
                    <Link to={`/task/${task.id}`} className="card-interactive block p-5">
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-display text-base font-bold text-foreground">{task.title}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            for {task.poster?.name} · {money(task.budget)}
                          </p>
                        </div>
                        <StatusBadge status={task.status} />
                      </div>
                      <ProgressBar milestones={task.milestones} progress={task.progress} />
                      {task.overdueCount > 0 && (
                        <p className="mt-3 text-xs font-semibold text-destructive">
                          {task.overdueCount} step{task.overdueCount === 1 ? "" : "s"} overdue — submit before this
                          affects your rating.
                        </p>
                      )}
                      {!task.milestonesAgreed && task.milestones.length > 0 && (
                        <p className="mt-3 text-xs font-semibold text-primary">
                          Waiting on you to agree to the steps.
                        </p>
                      )}
                    </Link>
                  </Reveal>
                ))}
              </Stagger>
            )}
          </TabsContent>

          <TabsContent value="applied">
            {counts.applied === 0 ? (
              <EmptyState
                icon={Send}
                title="No open applications"
                description="Tasks you apply for show up here until the poster decides."
                action={<Button asChild variant="outline"><Link to="/browse">Browse tasks</Link></Button>}
              />
            ) : (
              <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {appliedTasks.filter((t) => !t.isAcceptor).map((task) => (
                  <Reveal key={task.id}><TaskCard task={task} /></Reveal>
                ))}
              </Stagger>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </PageTransition>
  );
}

function MiniProgress({ task }: { task: Task }) {
  return (
    <div className="border-t border-border pt-3">
      <div className="mb-2 flex items-center gap-2">
        <Avatar user={task.acceptor} size={22} />
        <span className="truncate text-xs text-muted-foreground">
          {task.acceptor?.name} · updated {timeAgo(task.createdAt)}
        </span>
      </div>
      <ProgressBar milestones={task.milestones} progress={task.progress} />
    </div>
  );
}
