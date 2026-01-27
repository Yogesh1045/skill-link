import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { Search, MapPin, Clock, Filter, ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { mockTasks, TaskCategory, WorkMode } from "@/lib/mockData";

const categories: TaskCategory[] = ['Technical', 'Creative', 'Manual', 'Tutoring', 'Consultation'];

function formatTimeAgo(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
}

export default function BrowseTasks() {
  const [searchQuery, setSearchQuery] = useState('');
  const [priceRange, setPriceRange] = useState([0, 5000]);
  const [selectedCategories, setSelectedCategories] = useState<TaskCategory[]>([]);
  const [selectedWorkMode, setSelectedWorkMode] = useState<WorkMode | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'budget_high' | 'budget_low' | 'urgency'>('newest');
  const [showFilters, setShowFilters] = useState(true);

  const filteredTasks = useMemo(() => {
    let filtered = mockTasks.filter(task => task.status === 'open' || task.status === 'in_progress');

    // Search
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(task =>
        task.title.toLowerCase().includes(query) ||
        task.description.toLowerCase().includes(query) ||
        task.skills.some(s => s.toLowerCase().includes(query))
      );
    }

    // Price range
    filtered = filtered.filter(task =>
      task.budgetMax >= priceRange[0] && task.budgetMin <= priceRange[1]
    );

    // Categories
    if (selectedCategories.length > 0) {
      filtered = filtered.filter(task => selectedCategories.includes(task.category));
    }

    // Work mode
    if (selectedWorkMode !== 'all') {
      filtered = filtered.filter(task => task.workMode === selectedWorkMode);
    }

    // Sort
    switch (sortBy) {
      case 'newest':
        filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        break;
      case 'budget_high':
        filtered.sort((a, b) => b.budgetMax - a.budgetMax);
        break;
      case 'budget_low':
        filtered.sort((a, b) => a.budgetMin - b.budgetMin);
        break;
      case 'urgency':
        const urgencyOrder = { urgent: 0, soon: 1, flexible: 2 };
        filtered.sort((a, b) => urgencyOrder[a.urgency] - urgencyOrder[b.urgency]);
        break;
    }

    return filtered;
  }, [searchQuery, priceRange, selectedCategories, selectedWorkMode, sortBy]);

  const toggleCategory = (category: TaskCategory) => {
    setSelectedCategories(prev =>
      prev.includes(category)
        ? prev.filter(c => c !== category)
        : [...prev, category]
    );
  };

  return (
    <div className="flex">
      {/* Filters Sidebar */}
      <Collapsible open={showFilters} onOpenChange={setShowFilters}>
        <CollapsibleContent className="w-64 shrink-0 border-r border-border p-4 space-y-6">
          <div>
            <h3 className="font-semibold text-foreground mb-4">Filters</h3>
            
            {/* Price Range */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">Price Range</Label>
              <Slider
                value={priceRange}
                onValueChange={setPriceRange}
                min={0}
                max={5000}
                step={50}
                className="py-2"
              />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>${priceRange[0]}</span>
                <span>${priceRange[1]}</span>
              </div>
            </div>
          </div>

          {/* Categories */}
          <div className="space-y-3">
            <Label className="text-sm font-medium">Categories</Label>
            {categories.map((category) => (
              <div key={category} className="flex items-center space-x-2">
                <Checkbox
                  id={category}
                  checked={selectedCategories.includes(category)}
                  onCheckedChange={() => toggleCategory(category)}
                />
                <Label htmlFor={category} className="text-sm font-normal cursor-pointer">
                  {category}
                </Label>
              </div>
            ))}
          </div>

          {/* Work Mode */}
          <div className="space-y-3">
            <Label className="text-sm font-medium">Work Mode</Label>
            <div className="space-y-2">
              {(['all', 'online', 'in_person', 'hybrid'] as const).map((mode) => (
                <Button
                  key={mode}
                  variant={selectedWorkMode === mode ? "default" : "ghost"}
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => setSelectedWorkMode(mode)}
                >
                  {mode === 'all' && 'All Types'}
                  {mode === 'online' && 'Online Only'}
                  {mode === 'in_person' && 'In-Person'}
                  {mode === 'hybrid' && 'Hybrid'}
                </Button>
              ))}
            </div>
          </div>

          {/* Clear Filters */}
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => {
              setPriceRange([0, 5000]);
              setSelectedCategories([]);
              setSelectedWorkMode('all');
            }}
          >
            Clear Filters
          </Button>
        </CollapsibleContent>
      </Collapsible>

      {/* Main Content */}
      <div className="flex-1 p-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search tasks by title, description, or skills..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-background border-border"
            />
          </div>
          <div className="flex gap-2">
            <CollapsibleTrigger asChild>
              <Button variant="outline" className="gap-2">
                <Filter className="h-4 w-4" />
                Filters
              </Button>
            </CollapsibleTrigger>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
              <SelectTrigger className="w-40 bg-background border-border">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest First</SelectItem>
                <SelectItem value="budget_high">Budget: High to Low</SelectItem>
                <SelectItem value="budget_low">Budget: Low to High</SelectItem>
                <SelectItem value="urgency">Most Urgent</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Results Count */}
        <p className="text-sm text-muted-foreground mb-4">
          Showing {filteredTasks.length} tasks
        </p>

        {/* Task Feed */}
        <div className="space-y-4">
          {filteredTasks.map((task) => (
            <Link key={task.id} to={`/task/${task.id}`}>
              <Card className="border-border bg-card hover:border-primary/50 transition-all duration-200">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <h3 className="font-semibold text-lg text-foreground truncate">
                          {task.title}
                        </h3>
                        {task.urgency === 'urgent' && (
                          <Badge variant="destructive" className="text-xs">Urgent</Badge>
                        )}
                        {task.urgency === 'soon' && (
                          <Badge className="text-xs bg-warning text-warning-foreground">Soon</Badge>
                        )}
                      </div>
                      
                      <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
                        {task.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-sm">
                        <Badge variant="outline">{task.category}</Badge>
                        <span className="text-primary font-medium">
                          ${task.budgetMin} - ${task.budgetMax}
                        </span>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {task.location}
                        </span>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          {task.duration}
                        </span>
                        <Badge variant="secondary" className="text-xs">
                          {task.workMode === 'online' && '🌐 Online'}
                          {task.workMode === 'in_person' && '📍 In-Person'}
                          {task.workMode === 'hybrid' && '🔄 Hybrid'}
                        </Badge>
                      </div>

                      {task.skills.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-3">
                          {task.skills.slice(0, 4).map((skill) => (
                            <Badge key={skill} variant="secondary" className="text-xs">
                              {skill}
                            </Badge>
                          ))}
                          {task.skills.length > 4 && (
                            <Badge variant="secondary" className="text-xs">
                              +{task.skills.length - 4} more
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-xs text-muted-foreground mb-1">
                        {formatTimeAgo(task.createdAt)}
                      </p>
                      <p className="text-sm font-medium text-primary">
                        {task.responses} responses
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {task.views} views
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}

          {filteredTasks.length === 0 && (
            <div className="text-center py-12">
              <p className="text-muted-foreground">No tasks found matching your criteria.</p>
              <Button
                variant="link"
                onClick={() => {
                  setSearchQuery('');
                  setPriceRange([0, 5000]);
                  setSelectedCategories([]);
                  setSelectedWorkMode('all');
                }}
              >
                Clear all filters
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
