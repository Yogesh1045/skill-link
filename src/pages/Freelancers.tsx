import { useState } from "react";
import { Search, Star, MapPin, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mockFreelancers, Freelancer } from "@/lib/mockData";

export default function Freelancers() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFreelancer, setSelectedFreelancer] = useState<Freelancer | null>(null);

  const filteredFreelancers = mockFreelancers.filter(freelancer => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return (
      freelancer.name.toLowerCase().includes(query) ||
      freelancer.title.toLowerCase().includes(query) ||
      freelancer.skills.some(s => s.toLowerCase().includes(query))
    );
  });

  return (
    <div className="p-6">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Find Freelancers</h1>
        <p className="text-muted-foreground mt-1">
          Discover talented freelancers ready to help with your tasks.
        </p>
      </div>

      {/* Search */}
      <div className="relative max-w-md mb-8">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search by name, title, or skill..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 bg-background border-border"
        />
      </div>

      {/* Freelancer Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filteredFreelancers.map((freelancer) => (
          <Card
            key={freelancer.id}
            className="border-border bg-card hover:border-primary/50 transition-all duration-200 cursor-pointer"
            onClick={() => setSelectedFreelancer(freelancer)}
          >
            <CardContent className="p-5">
              <div className="flex items-start gap-4">
                <div className="relative">
                  <img
                    src={freelancer.avatar}
                    alt={freelancer.name}
                    className="h-14 w-14 rounded-full bg-muted"
                  />
                  <span
                    className={`absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-card ${
                      freelancer.availability === 'available'
                        ? 'bg-success'
                        : freelancer.availability === 'busy'
                        ? 'bg-warning'
                        : 'bg-muted'
                    }`}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-foreground truncate">{freelancer.name}</h3>
                  <p className="text-sm text-muted-foreground truncate">{freelancer.title}</p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between">
                <span className="text-lg font-bold text-primary">${freelancer.hourlyRate}/hr</span>
                <div className="flex items-center gap-1">
                  <Star className="h-4 w-4 fill-warning text-warning" />
                  <span className="font-medium text-foreground">{freelancer.rating}</span>
                  <span className="text-sm text-muted-foreground">({freelancer.reviewCount})</span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <MapPin className="h-3 w-3" />
                <span className="truncate">{freelancer.location}</span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1">
                {freelancer.skills.slice(0, 3).map((skill) => (
                  <Badge key={skill} variant="secondary" className="text-xs">
                    {skill}
                  </Badge>
                ))}
                {freelancer.skills.length > 3 && (
                  <Badge variant="secondary" className="text-xs">
                    +{freelancer.skills.length - 3}
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {filteredFreelancers.length === 0 && (
        <div className="text-center py-12">
          <p className="text-muted-foreground">No freelancers found matching your search.</p>
        </div>
      )}

      {/* Freelancer Detail Modal */}
      <Dialog open={!!selectedFreelancer} onOpenChange={() => setSelectedFreelancer(null)}>
        <DialogContent className="max-w-lg">
          {selectedFreelancer && (
            <>
              <DialogHeader>
                <div className="flex items-start gap-4">
                  <img
                    src={selectedFreelancer.avatar}
                    alt={selectedFreelancer.name}
                    className="h-16 w-16 rounded-full bg-muted"
                  />
                  <div>
                    <DialogTitle className="text-xl">{selectedFreelancer.name}</DialogTitle>
                    <p className="text-muted-foreground">{selectedFreelancer.title}</p>
                    <div className="flex items-center gap-3 mt-2">
                      <div className="flex items-center gap-1">
                        <Star className="h-4 w-4 fill-warning text-warning" />
                        <span className="font-medium">{selectedFreelancer.rating}</span>
                        <span className="text-sm text-muted-foreground">
                          ({selectedFreelancer.reviewCount} reviews)
                        </span>
                      </div>
                      <Badge
                        variant={
                          selectedFreelancer.availability === 'available'
                            ? 'default'
                            : 'secondary'
                        }
                        className={
                          selectedFreelancer.availability === 'available'
                            ? 'bg-success text-success-foreground'
                            : ''
                        }
                      >
                        {selectedFreelancer.availability.charAt(0).toUpperCase() +
                          selectedFreelancer.availability.slice(1)}
                      </Badge>
                    </div>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-4 mt-4">
                <div>
                  <h4 className="font-medium text-foreground mb-2">About</h4>
                  <p className="text-sm text-muted-foreground">{selectedFreelancer.bio}</p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Hourly Rate</p>
                    <p className="text-lg font-bold text-primary">${selectedFreelancer.hourlyRate}/hr</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Tasks Completed</p>
                    <p className="text-lg font-bold text-foreground">{selectedFreelancer.completedTasks}</p>
                  </div>
                </div>

                <div>
                  <h4 className="font-medium text-foreground mb-2">Skills</h4>
                  <div className="flex flex-wrap gap-2">
                    {selectedFreelancer.skills.map((skill) => (
                      <Badge key={skill} variant="secondary">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <MapPin className="h-4 w-4" />
                  {selectedFreelancer.location}
                </div>

                <div className="flex gap-2 pt-4">
                  <Button className="flex-1">Invite to Task</Button>
                  <Button variant="outline" className="flex-1">Send Message</Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
