import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Eye, MessageCircle, MoreVertical, Trash2, Edit, CheckCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { mockTasks } from "@/lib/mockData";

function formatTimeAgo(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 60) return `${diffMins} minutes ago`;
  if (diffHours < 24) return `${diffHours} hours ago`;
  return `${diffDays} days ago`;
}

export default function MyTasks() {
  const [activeTab, setActiveTab] = useState('all');

  // Get user's tasks (those posted by "You")
  const userTasks = mockTasks.filter(task => task.postedBy === 'You');

  const filteredTasks = userTasks.filter(task => {
    if (activeTab === 'all') return true;
    if (activeTab === 'active') return task.status === 'open' || task.status === 'in_progress';
    if (activeTab === 'completed') return task.status === 'completed';
    return true;
  });

  const stats = {
    total: userTasks.length,
    active: userTasks.filter(t => t.status === 'open' || t.status === 'in_progress').length,
    completed: userTasks.filter(t => t.status === 'completed').length,
    totalResponses: userTasks.reduce((sum, t) => sum + t.responses, 0),
  };

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-foreground">My Tasks</h1>
          <p className="text-muted-foreground mt-1">
            Manage and track all your posted tasks.
          </p>
        </div>
        <Button asChild className="gap-2">
          <Link to="/create-task">
            <Plus className="h-4 w-4" />
            Post New Task
          </Link>
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Total Tasks</p>
            <p className="text-2xl font-bold text-foreground">{stats.total}</p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Active</p>
            <p className="text-2xl font-bold text-primary">{stats.active}</p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Completed</p>
            <p className="text-2xl font-bold text-success">{stats.completed}</p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Total Responses</p>
            <p className="text-2xl font-bold text-foreground">{stats.totalResponses}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="bg-secondary">
          <TabsTrigger value="all">All ({userTasks.length})</TabsTrigger>
          <TabsTrigger value="active">Active ({stats.active})</TabsTrigger>
          <TabsTrigger value="completed">Completed ({stats.completed})</TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab} className="space-y-4">
          {filteredTasks.length === 0 ? (
            <Card className="border-border bg-card">
              <CardContent className="p-12 text-center">
                <p className="text-muted-foreground mb-4">No tasks found.</p>
                <Button asChild>
                  <Link to="/create-task">Post Your First Task</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            filteredTasks.map((task) => (
              <Card key={task.id} className="border-border bg-card hover:border-primary/30 transition-colors">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 mb-2">
                        <Link
                          to={`/task/${task.id}`}
                          className="font-semibold text-lg text-foreground hover:text-primary transition-colors truncate"
                        >
                          {task.title}
                        </Link>
                        {task.status === 'open' && (
                          <Badge className="bg-success text-success-foreground shrink-0">Open</Badge>
                        )}
                        {task.status === 'in_progress' && (
                          <Badge className="bg-primary text-primary-foreground shrink-0">In Progress</Badge>
                        )}
                        {task.status === 'completed' && (
                          <Badge variant="secondary" className="shrink-0">Completed</Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Eye className="h-4 w-4" />
                          {task.views} views
                        </span>
                        <span className="flex items-center gap-1">
                          <MessageCircle className="h-4 w-4" />
                          {task.responses} responses
                        </span>
                        <Badge variant="outline">{task.category}</Badge>
                        <span className="text-primary font-medium">
                          ${task.budgetMin} - ${task.budgetMax}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground mt-2">
                        Posted {formatTimeAgo(task.createdAt)}
                      </p>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="shrink-0">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                          <Link to={`/task/${task.id}`} className="flex items-center gap-2">
                            <Eye className="h-4 w-4" />
                            View Details
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem className="flex items-center gap-2">
                          <Edit className="h-4 w-4" />
                          Edit Task
                        </DropdownMenuItem>
                        {task.status === 'open' && (
                          <DropdownMenuItem className="flex items-center gap-2 text-success">
                            <CheckCircle className="h-4 w-4" />
                            Mark Complete
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem className="flex items-center gap-2 text-destructive">
                          <Trash2 className="h-4 w-4" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
