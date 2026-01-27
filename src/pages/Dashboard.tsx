import { Link } from "react-router-dom";
import { Plus, FileText, MessageCircle, Eye, TrendingUp, Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { mockTasks, mockFreelancers, getTotalUnreadMessages } from "@/lib/mockData";

const stats = [
  { 
    title: "Active Tasks", 
    value: mockTasks.filter(t => t.status === 'open' || t.status === 'in_progress').length.toString(),
    icon: FileText,
    change: "+2 this week"
  },
  { 
    title: "Total Responses", 
    value: mockTasks.reduce((sum, t) => sum + t.responses, 0).toString(),
    icon: TrendingUp,
    change: "+12 new"
  },
  { 
    title: "Unread Messages", 
    value: getTotalUnreadMessages().toString(),
    icon: MessageCircle,
    change: "3 conversations"
  },
  { 
    title: "Total Views", 
    value: mockTasks.reduce((sum, t) => sum + t.views, 0).toString(),
    icon: Eye,
    change: "Last 7 days"
  },
];

const recentActivity = [
  { type: "response", message: "Alex Chen responded to your task", time: "15 min ago", task: "Build a React Dashboard" },
  { type: "view", message: "Your task received 10 new views", time: "1 hour ago", task: "Logo Design for Coffee Shop" },
  { type: "message", message: "New message from Michael Brown", time: "3 hours ago", task: "Furniture Assembly Help" },
  { type: "completed", message: "Task marked as completed", time: "1 day ago", task: "Garden Landscaping Project" },
];

export default function Dashboard() {
  const openTasks = mockTasks.filter(t => t.status === 'open').slice(0, 3);
  const featuredFreelancers = mockFreelancers.filter(f => f.availability === 'available').slice(0, 4);

  return (
    <div className="p-6 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Welcome back, John!</h1>
          <p className="text-muted-foreground mt-1">Here's what's happening with your tasks today.</p>
        </div>
        <Button asChild size="lg" className="gap-2">
          <Link to="/create-task">
            <Plus className="h-5 w-5" />
            Post New Task
          </Link>
        </Button>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.title} className="border-border bg-card">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">{stat.title}</p>
                  <p className="text-3xl font-bold text-foreground mt-1">{stat.value}</p>
                  <p className="text-xs text-muted-foreground mt-1">{stat.change}</p>
                </div>
                <div className="h-12 w-12 rounded-lg bg-primary/10 flex items-center justify-center">
                  <stat.icon className="h-6 w-6 text-primary" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Tasks */}
        <Card className="lg:col-span-2 border-border bg-card">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-lg font-semibold">Your Open Tasks</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/my-tasks">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {openTasks.map((task) => (
              <Link
                key={task.id}
                to={`/task/${task.id}`}
                className="block p-4 rounded-lg border border-border hover:border-primary/50 transition-colors"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-foreground truncate">{task.title}</h3>
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">
                        {task.category}
                      </Badge>
                      <Badge variant="secondary" className="text-xs">
                        ${task.budgetMin} - ${task.budgetMax}
                      </Badge>
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {task.duration}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-medium text-primary">{task.responses} responses</p>
                    <p className="text-xs text-muted-foreground">{task.views} views</p>
                  </div>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {recentActivity.map((activity, index) => (
              <div key={index} className="flex items-start gap-3 pb-3 border-b border-border last:border-0 last:pb-0">
                <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                  {activity.type === 'response' && <TrendingUp className="h-4 w-4 text-primary" />}
                  {activity.type === 'view' && <Eye className="h-4 w-4 text-muted-foreground" />}
                  {activity.type === 'message' && <MessageCircle className="h-4 w-4 text-primary" />}
                  {activity.type === 'completed' && <FileText className="h-4 w-4 text-success" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground">{activity.message}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{activity.task}</p>
                  <p className="text-xs text-muted-foreground mt-1">{activity.time}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Featured Freelancers */}
      <Card className="border-border bg-card">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-lg font-semibold">Featured Freelancers</CardTitle>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/freelancers">View all</Link>
          </Button>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {featuredFreelancers.map((freelancer) => (
              <div
                key={freelancer.id}
                className="p-4 rounded-lg border border-border hover:border-primary/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <img
                    src={freelancer.avatar}
                    alt={freelancer.name}
                    className="h-12 w-12 rounded-full bg-muted"
                  />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-medium text-foreground truncate">{freelancer.name}</h4>
                    <p className="text-xs text-muted-foreground truncate">{freelancer.title}</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-sm">
                  <span className="text-primary font-medium">${freelancer.hourlyRate}/hr</span>
                  <span className="text-muted-foreground">⭐ {freelancer.rating}</span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
