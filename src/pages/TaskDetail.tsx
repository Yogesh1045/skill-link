import { useParams, Link, useNavigate } from "react-router-dom";
import { ArrowLeft, MapPin, Clock, Calendar, Eye, MessageCircle, Edit, XCircle, CheckCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { getTaskById, mockFreelancers } from "@/lib/mockData";

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function TaskDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const task = getTaskById(id || '');

  if (!task) {
    return (
      <div className="p-6 text-center">
        <h1 className="text-2xl font-bold text-foreground mb-4">Task not found</h1>
        <Button asChild>
          <Link to="/browse">Browse Tasks</Link>
        </Button>
      </div>
    );
  }

  // Mock interested freelancers for this task
  const interestedFreelancers = mockFreelancers
    .filter(f => f.skills.some(s => task.skills.includes(s)))
    .slice(0, 3);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* Back Button */}
      <Button
        variant="ghost"
        size="sm"
        className="mb-4 gap-2"
        onClick={() => navigate(-1)}
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </Button>

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">{task.title}</h1>
            {task.status === 'open' && (
              <Badge className="bg-success text-success-foreground">Open</Badge>
            )}
            {task.status === 'in_progress' && (
              <Badge className="bg-primary text-primary-foreground">In Progress</Badge>
            )}
            {task.status === 'completed' && (
              <Badge variant="secondary">Completed</Badge>
            )}
          </div>
          <p className="text-muted-foreground">Posted by {task.postedBy}</p>
        </div>

        <div className="flex gap-2">
          {task.postedBy === 'You' && (
            <>
              <Button variant="outline" size="sm" className="gap-2">
                <Edit className="h-4 w-4" />
                Edit
              </Button>
              <Button variant="outline" size="sm" className="gap-2 text-destructive hover:text-destructive">
                <XCircle className="h-4 w-4" />
                Close
              </Button>
            </>
          )}
          {task.postedBy !== 'You' && (
            <Button size="sm" className="gap-2">
              <MessageCircle className="h-4 w-4" />
              Contact Requester
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Description */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-lg">Description</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-foreground whitespace-pre-wrap">{task.description}</p>
            </CardContent>
          </Card>

          {/* Skills */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-lg">Required Skills</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {task.skills.map((skill) => (
                  <Badge key={skill} variant="secondary" className="text-sm">
                    {skill}
                  </Badge>
                ))}
                {task.skills.length === 0 && (
                  <p className="text-muted-foreground">No specific skills required</p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Interested Freelancers */}
          <Card className="border-border bg-card">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-lg">Interested Freelancers ({task.responses})</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/freelancers">View all</Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {interestedFreelancers.map((freelancer) => (
                <div
                  key={freelancer.id}
                  className="flex items-center justify-between p-4 rounded-lg border border-border"
                >
                  <div className="flex items-center gap-4">
                    <img
                      src={freelancer.avatar}
                      alt={freelancer.name}
                      className="h-12 w-12 rounded-full bg-muted"
                    />
                    <div>
                      <h4 className="font-medium text-foreground">{freelancer.name}</h4>
                      <p className="text-sm text-muted-foreground">{freelancer.title}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-sm text-primary font-medium">
                          ${freelancer.hourlyRate}/hr
                        </span>
                        <span className="text-sm text-muted-foreground">
                          ⭐ {freelancer.rating} ({freelancer.reviewCount})
                        </span>
                      </div>
                    </div>
                  </div>
                  <Button size="sm" asChild>
                    <Link to="/messages">Message</Link>
                  </Button>
                </div>
              ))}

              {interestedFreelancers.length === 0 && (
                <p className="text-muted-foreground text-center py-4">
                  No freelancers have responded yet
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Task Details */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-lg">Task Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-sm text-muted-foreground">Budget</p>
                <p className="text-lg font-semibold text-primary">
                  ${task.budgetMin} - ${task.budgetMax}
                </p>
              </div>

              <Separator />

              <div>
                <p className="text-sm text-muted-foreground">Category</p>
                <Badge variant="outline" className="mt-1">{task.category}</Badge>
              </div>

              <Separator />

              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-sm text-muted-foreground">Duration</p>
                  <p className="text-foreground">{task.duration}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-sm text-muted-foreground">Location</p>
                  <p className="text-foreground">{task.location}</p>
                </div>
              </div>

              <div>
                <p className="text-sm text-muted-foreground">Work Mode</p>
                <Badge variant="secondary" className="mt-1">
                  {task.workMode === 'online' && '🌐 Online'}
                  {task.workMode === 'in_person' && '📍 In-Person'}
                  {task.workMode === 'hybrid' && '🔄 Hybrid'}
                </Badge>
              </div>

              <div>
                <p className="text-sm text-muted-foreground">Urgency</p>
                <Badge
                  variant={task.urgency === 'urgent' ? 'destructive' : task.urgency === 'soon' ? 'default' : 'secondary'}
                  className="mt-1"
                >
                  {task.urgency.charAt(0).toUpperCase() + task.urgency.slice(1)}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Stats */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-lg">Activity</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-2">
                  <Eye className="h-4 w-4" />
                  Views
                </span>
                <span className="font-medium text-foreground">{task.views}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-2">
                  <MessageCircle className="h-4 w-4" />
                  Responses
                </span>
                <span className="font-medium text-foreground">{task.responses}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  Posted
                </span>
                <span className="font-medium text-foreground text-sm">
                  {formatDate(task.createdAt)}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
